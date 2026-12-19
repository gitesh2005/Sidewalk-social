import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import { MongoClient, ObjectId } from 'mongodb';

const clean=(v,max)=>typeof v==='string'?v.trim().slice(0,max+1):'';
const fail=(status,message)=>Object.assign(new Error(message),{status});
const scryptAsync=promisify(scrypt);
const hash=(password,salt)=>scryptAsync(password,salt,64);
const id=(v)=>typeof v==='string'&&/^[a-f0-9]{24}$/i.test(v)?new ObjectId(v):null;
const profile=({_id,username})=>({id:String(_id),username});
const commentView=({username,text,createdAt,_id})=>({id:String(_id),username,text,createdAt});
const postView=(p)=>({id:String(p._id),username:p.username,text:p.text,image:p.image,createdAt:p.createdAt,likes:p.likes.map(l=>l.username),comments:p.comments.map(commentView)});

export function validImage(v) {
  if(typeof v!=='string'||v.length>700000)return false;
  const found=/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(v);
  if(!found)return false;
  const b=Buffer.from(found[2],'base64');
  if (b.toString('base64')!==found[2]||b.length>512000)return false;
  if(found[1]==='png'){
    return b.length>=45&&b.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))
      &&b.readUInt32BE(8)===13&&b.toString('ascii',12,16)==='IHDR'
      &&b.readUInt32BE(16)>0&&b.readUInt32BE(16)<=4096
      &&b.readUInt32BE(20)>0&&b.readUInt32BE(20)<=4096
      &&b.subarray(-12).equals(Buffer.from('0000000049454e44ae426082','hex'));
  }
  if(found[1]==='jpeg')return b.length>=16&&b.subarray(0,3).equals(Buffer.from('ffd8ff','hex'))&&b.subarray(-2).equals(Buffer.from('ffd9','hex'));
  return b.length>=20&&b.toString('ascii',0,4)==='RIFF'&&b.readUInt32LE(4)===b.length-8
    &&b.toString('ascii',8,12)==='WEBP'&&['VP8 ','VP8L','VP8X'].includes(b.toString('ascii',12,16));
}

export function createApp(db,{secret,origin='http://localhost:5173',proxy=false}={}) {
  if(typeof secret!=='string'||secret.length<32)throw new Error('JWT_SECRET must have at least 32 characters');
  const users=db.collection('users'),posts=db.collection('posts');
  const app=express();
  if(proxy)app.set('trust proxy',1);
  app.use(helmet(),cors({origin}),rateLimit({windowMs:60000,limit:160,standardHeaders:'draft-8',legacyHeaders:false}),express.json({limit:'740kb'}));
  const authLimit=rateLimit({windowMs:15*60000,limit:25,standardHeaders:'draft-8',legacyHeaders:false});
  const writeLimit=rateLimit({windowMs:60000,limit:35,standardHeaders:'draft-8',legacyHeaders:false});
  const issue=(u)=>({user:profile(u),token:jwt.sign({sub:String(u._id)},secret,{algorithm:'HS256',issuer:'sidewalk-api',expiresIn:'4h'})});
  const mustAuth=async(req,res,next)=>{
    try{
      const token=/^Bearer (\S+)$/.exec(req.get('authorization')||'')?.[1];
      if(!token)throw fail(401,'Sign in to continue.');
      let payload; try{payload=jwt.verify(token,secret,{algorithms:['HS256'],issuer:'sidewalk-api'});}catch{throw fail(401,'Session expired. Sign in again.');}
      if(!id(payload.sub))throw fail(401,'Session expired. Sign in again.');
      const user=await users.findOne({_id:id(payload.sub)},{projection:{username:1}});
      if(!user)throw fail(401,'Sign in to continue.');
      req.user=user;next();
    }catch(e){next(e);}
  };
  app.get('/api/health',async(req,res)=>{await db.command({ping:1});res.json({ok:true});});
  app.post('/api/auth/signup',authLimit,async(req,res)=>{
    const username=clean(req.body?.username,24),email=clean(req.body?.email,254).toLowerCase(),password=req.body?.password;
    if(!/^[a-z0-9_]{3,24}$/i.test(username))throw fail(400,'Use 3–24 letters, numbers or underscores for your username.');
    if(email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||typeof password!=='string'||password.length<8||password.length>128)throw fail(400,'Enter a valid email and an 8–128 character password.');
    const salt=randomBytes(16).toString('hex');
    const u={_id:new ObjectId(),username,handle:username.toLowerCase(),email,salt,hash:(await hash(password,salt)).toString('hex')};
    try{await users.insertOne(u);}catch(e){if(e.code===11000)throw fail(409,'Email or username is already in use.');throw e;}
    res.status(201).json(issue(u));
  });
  app.post('/api/auth/login',authLimit,async(req,res)=>{
    const identifier=clean(req.body?.identifier??req.body?.email,254).toLowerCase(),password=req.body?.password;
    const isEmail=/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier),isHandle=/^[a-z0-9_]{3,24}$/.test(identifier);
    if(identifier.length>254||(!isEmail&&!isHandle)||typeof password!=='string'||password.length<1||password.length>128)throw fail(400,'Enter a valid email or username and password.');
    const u=await users.findOne(isEmail?{email:identifier}:{handle:identifier});
    const derived=await hash(password,u?.salt??'00000000000000000000000000000000');
    if(!u||!timingSafeEqual(derived,Buffer.from(u.hash,'hex')))throw fail(401,'Email, username or password is incorrect.');
    res.json(issue(u));
  });
  app.get('/api/me',mustAuth,(req,res)=>res.json(profile(req.user)));
  app.get('/api/posts',async(req,res)=>{
    const cursor=req.query.before===undefined?null:id(req.query.before);
    if(req.query.before!==undefined&&!cursor)throw fail(400,'Invalid feed cursor.');
    const found=await posts.find(cursor?{_id:{$lt:cursor}}:{}).sort({_id:-1}).limit(7).toArray();
    const page=found.slice(0,6);
    res.json({items:page.map(postView),next:found.length>6?String(page.at(-1)._id):null});
  });
  app.post('/api/posts',mustAuth,writeLimit,async(req,res)=>{
    const text=clean(req.body?.text,1000),image=req.body?.image??null;
    if(text.length>1000||(!text&&!image))throw fail(400,'Add text (up to 1,000 characters) or an image.');
    if(image!==null&&!validImage(image))throw fail(400,'Use a PNG, JPEG or WebP image under 500 KB.');
    const p={_id:new ObjectId(),userId:req.user._id,username:req.user.username,text,image,likes:[],comments:[],createdAt:new Date()};
    await posts.insertOne(p);res.status(201).json(postView(p));
  });
  app.put('/api/posts/:id/like',mustAuth,writeLimit,async(req,res)=>{
    const _id=id(req.params.id),uid=req.user._id,username=req.user.username,liked=req.body?.liked;
    if(!_id||typeof liked!=='boolean')throw fail(400,'Invalid like request.');
    if(liked)await posts.updateOne({_id,'likes.userId':{$ne:uid},'likes.1999':{$exists:false}},{$push:{likes:{userId:uid,username}}});
    else await posts.updateOne({_id},{$pull:{likes:{userId:uid}}});
    const p=await posts.findOne({_id});if(!p)throw fail(404,'Post not found.');
    if(liked&&!p.likes.some(l=>String(l.userId)===String(uid)))throw fail(409,'This post has reached its like limit.');
    res.json(postView(p));
  });
  app.post('/api/posts/:id/comments',mustAuth,writeLimit,async(req,res)=>{
    const _id=id(req.params.id),text=clean(req.body?.text,300);
    if(!_id||!text||text.length>300)throw fail(400,'Write a comment up to 300 characters.');
    const c={_id:new ObjectId(),userId:req.user._id,username:req.user.username,text,createdAt:new Date()};
    const p=await posts.findOneAndUpdate({_id,'comments.199':{$exists:false}},{$push:{comments:c}},{returnDocument:'after'});
    if(!p)throw fail(409,'Post unavailable or comment limit reached.');
    res.status(201).json(postView(p));
  });
  app.use((req,res)=>res.status(404).json({error:'Not found.'}));
  app.use((e,req,res,next)=>{
    if(res.headersSent)return next(e);
    const status=e.status>=400&&e.status<500?e.status:500;
    if(status===500)console.error('Request failed:',e.name);
    res.status(status).json({error:status===500?'Something went wrong.':status===413?'Request is too large.':e.type==='entity.parse.failed'?'Invalid JSON.':e.message});
  });
  return app;
}

async function main(){
  const uri=process.env.MONGODB_URI;
  if(!uri)throw new Error('MONGODB_URI is required');
  const client=await new MongoClient(uri,{serverSelectionTimeoutMS:10000}).connect();
  const db=client.db(process.env.MONGODB_DB||'sidewalk');
  await Promise.all([db.collection('users').createIndex({email:1},{unique:true}),db.collection('users').createIndex({handle:1},{unique:true})]);
  const app=createApp(db,{secret:process.env.JWT_SECRET,origin:process.env.CLIENT_ORIGIN,proxy:process.env.RENDER==='true'});
  const server=app.listen(process.env.PORT||4000,()=>console.log('Sidewalk API ready'));
  process.once('SIGTERM',()=>server.close(()=>client.close()));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error('Startup failed:',e.name);process.exit(1);});
