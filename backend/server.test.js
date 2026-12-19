import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {ObjectId,MongoClient} from 'mongodb';
import jwt from 'jsonwebtoken';
import {createApp,validImage} from './server.js';

const secret='test-suite-key-not-for-production-123';
const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0hQAAAAASUVORK5CYII=';
const alice={username:'Alice',email:'alice@example.test',password:'test-password-1'};
const bob={username:'Bob',email:'bob@example.test',password:'test-password-2'};

// Small explicit adapter for exactly the operations the route handlers use.
// Its outcomes verify HTTP contracts, not MongoDB query semantics; the same
// signup/post/interaction scenario below also runs against real MongoDB.
function doubles(){
 const tables={users:[],posts:[]};
 const get=(row,field)=>field.split('.').reduce((r,k)=>r?.[k],row);
 const same=(a,b)=>a instanceof ObjectId&&b instanceof ObjectId?a.equals(b):a===b;
 const matches=(r,f)=>Object.entries(f).every(([field,value])=>{
   if(value?.$exists!==undefined)return (get(r,field)!==undefined)===value.$exists;
   if(value?.$lt!==undefined)return String(get(r,field))<String(value.$lt);
   if(field==='likes.userId'&&value?.$ne)return !r.likes.some(l=>same(l.userId,value.$ne));
   return same(get(r,field),value);
 });
 function apply(row,change){
  for(const [f,v] of Object.entries(change.$push??{}))row[f].push(v);
  for(const [f,v] of Object.entries(change.$pull??{}))row[f]=row[f].filter(x=>!matches(x,v));
 }
 return {tables,command:async()=>({ok:1}),collection(name){
   const rows=tables[name];
   return {
    async insertOne(r){if(name==='users'&&rows.some(u=>u.email===r.email||u.handle===r.handle))throw Object.assign(new Error('Duplicate test account'),{code:11000});rows.push(r);},
    async findOne(query){return rows.find(r=>matches(r,query))??null;},
    find(query){let results=rows.filter(r=>matches(r,query));return {sort(){results.sort((a,b)=>String(b._id).localeCompare(String(a._id)));return this;},limit(n){results=results.slice(0,n);return this;},async toArray(){return results;}};},
    async updateOne(query,update){const row=rows.find(r=>matches(r,query));if(row)apply(row,update);},
    async findOneAndUpdate(query,update){const row=rows.find(r=>matches(r,query));if(row)apply(row,update);return row??null;}
   };
 }};
}
async function http(t,db=doubles()){
 const server=createApp(db,{secret,origin:'http://localhost:5173'}).listen(0,'127.0.0.1');
 await new Promise((resolve,reject)=>server.once('listening',resolve).once('error',reject));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const url='http://127.0.0.1:'+server.address().port+'/api';
 const raw=(path,init)=>fetch(url+path,init);
 const call=async(path,status,body,token,method=body===undefined?'GET':'POST')=>{
  const response=await raw(path,{method,body:body===undefined?undefined:JSON.stringify(body),headers:{...(body!==undefined&&{'Content-Type':'application/json'}),...(token&&{Authorization:'Bearer '+token})}});
  const result=await response.json();
  assert.equal(response.status,status,path+': '+JSON.stringify(result));return result;
 };
 return {call,raw,db};
}

test('image validation rejects malformed base64, SVG, truncated headers and oversized uploads',()=>{
 assert.equal(validImage(png),true);
 for(const bad of ['data:image/svg+xml;base64,PHN2Zz4=','data:image/png;base64,ZmFrZQ==','data:image/png;base64,iVBORw0KGgo=','data:image/png;base64,'+'A'.repeat(700001),null,{}])assert.equal(validImage(bad),false);
 const bytes=Buffer.from(png.split(',')[1],'base64');
 bytes.writeUInt32BE(4097,16);
 assert.equal(validImage('data:image/png;base64,'+bytes.toString('base64')),false);
});

test('signup validates username, email and password; account conflicts are case-insensitive',async(t)=>{
 const {call,db}=await http(t);
 for(const changes of [{username:'bad!'},{username:'a'},{email:'bad'},{password:'tiny'},{password:'x'.repeat(129)}])await call('/auth/signup',400,{...alice,...changes});
 const created=await call('/auth/signup',201,alice);
 assert.deepEqual(Object.keys(created.user).sort(),['id','username']);
 await call('/auth/signup',409,{...alice,email:'ALICE@EXAMPLE.TEST',username:'Other'});
 await call('/auth/signup',409,{...alice,email:'other@example.test',username:'aLiCe'});
 const record=db.tables.users[0];
 assert.notEqual(record.hash,alice.password);assert.equal(record.hash.length,128);assert.equal(record.salt.length,32);
});
test('login rejects invalid credentials and returns sanitized account for valid token',async(t)=>{
 const {call}=await http(t);
 await call('/auth/signup',201,alice);
 await call('/auth/login',401,{...alice,password:'not-the-password'});
 await call('/auth/login',401,{...alice,email:'nobody@example.test'});
 await call('/auth/login',400,{email:alice.email,password:1});
 const session=await call('/auth/login',200,{email:'ALICE@EXAMPLE.TEST',password:alice.password});
 assert.deepEqual(await call('/me',200,undefined,session.token),session.user);
 const viaUsername=await call('/auth/login',200,{identifier:'ALICE',password:alice.password});
 assert.deepEqual(viaUsername.user,session.user);
 const viaEmail=await call('/auth/login',200,{identifier:'alice@example.test',password:alice.password});
 assert.deepEqual(viaEmail.user,session.user);
 await call('/auth/login',401,{identifier:'Alice',password:'wrong-password'});
 await call('/auth/login',401,{identifier:'Unknown',password:alice.password});
 await call('/auth/login',400,{identifier:{$ne:null},password:alice.password});
 assert.equal((await call('/health',200)).ok,true);
});
test('protected routes reject absent, expired and wrong-issuer tokens',async(t)=>{
 const {call}=await http(t);
 const session=await call('/auth/signup',201,alice);
 await call('/posts',401,{text:'missing session'});
 await call('/me',401,undefined,'invalid');
 for(const opts of [{issuer:'sidewalk-api',expiresIn:-1},{issuer:'other',expiresIn:120}])await call('/me',401,undefined,jwt.sign({sub:session.user.id},secret,opts));
 await call('/me',401,undefined,jwt.sign({sub:'bad'},secret,{issuer:'sidewalk-api'}));
 await call('/me',401,undefined,jwt.sign({sub:new ObjectId().toString()},secret,{issuer:'sidewalk-api'}));
});
test('HTTP errors preserve body limits, safe JSON parse errors and precise origin',async(t)=>{
 const {call,raw}=await http(t);
 const headers={'Content-Type':'application/json'};
 const malformed=await raw('/posts',{method:'POST',headers,body:'{"text":'});
 assert.equal(malformed.status,400);assert.equal((await malformed.json()).error,'Invalid JSON.');
 const huge=await raw('/posts',{method:'POST',headers,body:JSON.stringify({text:'a'.repeat(800000)})});
 assert.equal(huge.status,413);
 const response=await raw('/health',{headers:{Origin:'https://example.test'}});
 assert.equal(response.headers.get('access-control-allow-origin'),'http://localhost:5173');
 await call('/not-found',404);
});
test('post validation rejects empty, overlong and malformed images',async(t)=>{
 const {call}=await http(t);
 const {token}=await call('/auth/signup',201,alice);
 for(const body of [{text:'   '},{text:'a'.repeat(1001)},{text:'ok',image:{}},{image:'data:image/png;base64,ZmFrZQ=='}])await call('/posts',400,body,token);
 await call('/posts?before=bad',400);
 await call('/posts?before=x&before=y',400);
});
test('likes and comments reject invalid input and unknown posts',async(t)=>{
 const {call}=await http(t);
 const {token}=await call('/auth/signup',201,alice);
 const p=await call('/posts',201,{text:'hello'},token);
 await call('/posts/'+p.id+'/like',400,{liked:'yes'},token,'PUT');
 await call('/posts/bad/like',400,{liked:true},token,'PUT');
 await call('/posts/'+new ObjectId()+'/like',404,{liked:true},token,'PUT');
 await call('/posts/'+p.id+'/comments',400,{text:' '},token);
 await call('/posts/'+p.id+'/comments',400,{text:'x'.repeat(301)},token);
 await call('/posts/'+p.id+'/comments',401,{text:'secret reply'});
 await call('/posts/'+new ObjectId()+'/comments',409,{text:'missing post'},token);
});
test('comment and like caps prevent unbounded Mongo documents',async(t)=>{
 const {call,db}=await http(t);
 const {token}=await call('/auth/signup',201,alice);
 const p=await call('/posts',201,{text:'hello'},token);
 const row=db.tables.posts[0];
 row.comments=Array.from({length:200},()=>({username:'Other',text:'Hi',_id:new ObjectId()}));
 row.likes=Array.from({length:2000},()=>({username:'Other',userId:new ObjectId()}));
 await call('/posts/'+p.id+'/comments',409,{text:'full'},token);
 await call('/posts/'+p.id+'/like',409,{liked:true},token,'PUT');
 assert.equal(row.comments.length,200);assert.equal(row.likes.length,2000);
});

async function scenario(t,db){
 const {call}=await http(t,db);
 const a=await call('/auth/signup',201,alice),b=await call('/auth/signup',201,bob);
 const login=await call('/auth/login',200,{email:alice.email,password:alice.password});
 assert.equal(login.user.username,'Alice');
 const text=await call('/posts',201,{text:'  Hello  '},a.token);assert.equal(text.text,'Hello');assert.equal(text.image,null);
 for(let i=0;i<4;i++)await call('/posts',201,{text:'Post '+i},a.token);
 const both=await call('/posts',201,{text:'Photo caption',image:png},a.token);
 assert.equal(both.image,png);assert.equal(both.text,'Photo caption');
 const p=await call('/posts',201,{image:png},a.token);
 assert.equal(p.text,'');assert.equal(p.username,'Alice');
 const first=await call('/posts',200);assert.equal(first.items.length,6);assert.equal(first.items[0].id,p.id);assert.equal(first.items[0].email,undefined);
 const second=await call('/posts?before='+first.next,200);assert.deepEqual(second.items.map(i=>i.id),[text.id]);assert.equal(second.next,null);
 const like=()=>call('/posts/'+p.id+'/like',200,{liked:true},b.token,'PUT');
 await Promise.all([like(),like()]);
 assert.deepEqual((await call('/posts',200)).items[0].likes,['Bob']);
 assert.deepEqual((await call('/posts/'+p.id+'/like',200,{liked:false},b.token,'PUT')).likes,[]);
 const comment=await call('/posts/'+p.id+'/comments',201,{text:' Great photo '},b.token);
 assert.equal(comment.comments[0].username,'Bob'); assert.equal(comment.comments[0].text,'Great photo');
 assert.deepEqual((await call('/posts',200)).items[0].comments,comment.comments);
}
test('complete request workflow with deterministic database adapter',async(t)=>scenario(t,doubles()));
test('complete workflow against isolated MongoDB',{skip:!process.env.TEST_MONGODB_URI},async(t)=>{
 const c=await MongoClient.connect(process.env.TEST_MONGODB_URI);
 const dbName=process.env.TEST_MONGODB_DB||'sidewalk_test_'+randomUUID().replaceAll('-','');
 assert.match(dbName,/^sidewalk_test_[a-zA-Z0-9_]+$/,'Only an isolated sidewalk_test_ database may be used.');
 const db=c.db(dbName);
 let cleanUp=false;
 t.after(async()=>{try{if(cleanUp)await db.dropDatabase();}finally{await c.close();}});
 assert.equal((await db.listCollections().toArray()).length,0,'Refusing to modify a nonempty test database.');
 cleanUp=true;
 await db.collection('users').createIndex({email:1},{unique:true});
 await db.collection('users').createIndex({handle:1},{unique:true});
 await scenario(t,db);
 assert.deepEqual((await db.listCollections().toArray()).map(x=>x.name).sort(),['posts','users']);
});

test('authentication rate limiter returns 429 after its configured request limit',async(t)=>{
 const {call,raw}=await http(t);
 for(let i=0;i<25;i++)await call('/auth/signup',400,{username:'wrong!'});
 const limited=await raw('/auth/signup',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
 assert.equal(limited.status,429);
 assert.ok(limited.headers.get('retry-after'));
});
