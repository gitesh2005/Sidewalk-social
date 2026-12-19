import React,{useEffect,useState,useRef} from 'react';
import {createRoot} from 'react-dom/client';
import './style.css';
const API=(import.meta.env.VITE_API_URL||'').replace(/\/$/,'');
const save=(s)=>{try{if(s)sessionStorage.setItem('sidewalk',JSON.stringify(s));else sessionStorage.removeItem('sidewalk');}catch{}};
const isSession=s=>!!s&&typeof s.token==='string'&&s.token.length>0&&typeof s.user?.username==='string'&&s.user.username.length>0;
const restore=()=>{try{const s=JSON.parse(sessionStorage.getItem('sidewalk'));if(isSession(s))return s;save(null);return null;}catch{save(null);return null;}};
async function request(path,{body,token,method='GET'}={}){
  const r=await fetch(API+'/api'+path,{method,headers:{...(body?{'Content-Type':'application/json'}:{}),...(token?{Authorization:'Bearer '+token}:{})},body:body?JSON.stringify(body):undefined,cache:'no-store',signal:AbortSignal.timeout(30000)});
  const d=await r.json().catch(()=>null);
  if(!r.ok||!d)throw Object.assign(new Error(d?.error||(r.status===429?'Too many requests. Try again shortly.':'The feed service is unavailable. Try again.')),{status:r.status});
  return d;
}
const avatar=(name)=>name.slice(0,2).toUpperCase();

function Auth({mode,onClose,onSuccess}){
 const [signup,setSignup]=useState(mode==='signup'),[error,setError]=useState(''),[busy,setBusy]=useState(false),[showPassword,setShowPassword]=useState(false);
 const dialog=useRef(null);
 useEffect(()=>{dialog.current.showModal();},[]);
 async function submit(e){
  e.preventDefault();setBusy(true);setError('');
  try{const body=Object.fromEntries(new FormData(e.currentTarget));const result=await request('/auth/'+(signup?'signup':'login'),{method:'POST',body});if(!isSession(result))throw new Error('Invalid session response. Try again.');onSuccess(result);}
  catch(err){setError(err.message);}finally{setBusy(false);}
 }
 return <dialog ref={dialog} onCancel={e=>{e.preventDefault();onClose();}}><button className="close plain" aria-label="Close" onClick={onClose}>×</button><div className="eyebrow">SIDEWALK ACCOUNT</div><h2>{signup?'Join the conversation':'Welcome back'}</h2><form onSubmit={submit}>{signup&&<label>Username<input autoComplete="username" name="username" required pattern="[a-zA-Z0-9_]{3,24}" title="3–24 letters, numbers or underscores"/></label>}{signup?<label key="signup-email">Email<input type="email" name="email" required maxLength={254} autoComplete="email"/></label>:<label key="login-identifier">Email or username<input type="text" name="identifier" required maxLength={254} autoComplete="username" autoCapitalize="none" spellCheck={false}/></label>}<label htmlFor="auth-password" className="password-label">Password</label><div className="password-field"><input id="auth-password" type={showPassword?'text':'password'} name="password" required minLength={signup?8:undefined} maxLength={128} autoComplete={signup?'new-password':'current-password'}/><button type="button" className="password-toggle" onClick={()=>setShowPassword(v=>!v)} aria-label={showPassword?'Hide password':'Show password'} aria-pressed={showPassword}><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>{showPassword&&<path d="m3 3 18 18"/>}</svg></button></div>{error&&<p role="alert" className="error">{error}</p>}<button className="primary" disabled={busy}>{busy?'Please wait…':signup?'Create account':'Sign in'}</button></form><button className="plain switch" onClick={()=>{setSignup(!signup);setError('');setShowPassword(false);}}>{signup?'Already a member? Sign in':'New here? Create an account'}</button></dialog>
}
function Composer({session,act,onPost,requireSignIn}){
 const [text,setText]=useState(''),[image,setImage]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[reading,setReading]=useState(false);
 const file=useRef(null),version=useRef(0);
 function pick(e){
  const f=e.target.files?.[0];if(!f)return;
  const read=++version.current;setError('');setReading(false);
  if(f.size>512000||!['image/png','image/jpeg','image/webp'].includes(f.type)){setImage(null);e.target.value='';setError('Choose a PNG, JPEG or WebP image under 500 KB.');return;}
  setImage(null);setReading(true);const reader=new FileReader();
  reader.onload=()=>{if(read===version.current){setImage(reader.result);setReading(false);}};
  reader.onerror=()=>{if(read===version.current){setError('Could not read this image.');setReading(false);}};
  reader.readAsDataURL(f);
 }
 async function publish(e){e.preventDefault();if(!session)return requireSignIn();setBusy(true);setError('');
  try{onPost(await act('/posts','POST',{text,image}));setText('');setImage(null);if(file.current)file.current.value='';}
  catch(err){setError(err.message);}finally{setBusy(false);}
 }
 return <form className="card composer" onSubmit={publish}><div className="row"><span className="avatar">{session?avatar(session.user.username):'✦'}</span><div><strong>Share something</strong><small>{session?'Posting as @'+session.user.username:'Text, photos, or both'}</small></div></div><textarea aria-label="Post text" placeholder="What’s on your mind?" maxLength={1000} value={text} onChange={e=>setText(e.target.value)}/>{image&&<div className="preview"><img alt="Image preview" src={image}/><button type="button" className="plain" onClick={()=>{version.current++;setImage(null);setReading(false);file.current.value='';}}>Remove photo</button></div>}{error&&<p role="alert" className="error">{error}</p>}<div className="between"><div><input hidden ref={file} type="file" accept="image/png,image/jpeg,image/webp" onChange={pick}/><button type="button" className="plain" onClick={()=>session?file.current.click():requireSignIn()}>＋ Add photo</button></div><button className="primary" disabled={busy||reading||!!session&&(!text.trim()&&!image)}>{busy?'Posting…':session?'Publish':'Sign in to post'}</button></div></form>
}
function Post({post:p,session,act,onUpdate,requireSignIn}){
 const [expanded,setExpanded]=useState(false),[text,setText]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[optimistic,setOptimistic]=useState(null);
 const current=p.likes.includes(session?.user.username),liked=optimistic??current;
 async function change(path,method,body){
  setBusy(true);setError('');try{onUpdate(await act('/posts/'+p.id+path,method,body));if(path==='/comments')setText('');}
  catch(err){setError(err.message);}finally{setBusy(false);setOptimistic(null);}
 }
 function like(){if(!session)return requireSignIn();setOptimistic(!liked);change('/like','PUT',{liked:!liked});}
 return <article className="card post"><div className="row"><span className="avatar">{avatar(p.username)}</span><div><strong>@{p.username}</strong><small><time dateTime={p.createdAt}>{new Date(p.createdAt).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'})}</time></small></div></div>{p.text&&<p className="post-text">{p.text}</p>}{p.image&&<img className="post-image" src={p.image} alt={'Photo shared by '+p.username} loading="lazy"/>}<div className="actions"><button type="button" aria-pressed={liked} disabled={busy} onClick={like}>{liked?'♥':'♡'} Like · {p.likes.length+Number(liked)-Number(current)}</button><button type="button" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>◇ Comments · {p.comments.length}</button></div>{error&&<p role="alert" className="error">{error}</p>}{expanded&&<section aria-label="Comments" className="comments">{p.comments.length===0&&<small>No comments yet.</small>}{p.comments.map(c=><div className="comment" key={c.id}><b>@{c.username}</b><p>{c.text}</p></div>)}{session?<form className="row" onSubmit={e=>{e.preventDefault();if(text.trim())change('/comments','POST',{text});}}><input aria-label="Write a comment" placeholder="Write a comment…" value={text} onChange={e=>setText(e.target.value)} maxLength={300}/><button className="primary" disabled={busy||!text.trim()}>Send</button></form>:<button className="plain" onClick={requireSignIn}>Sign in to comment</button>}</section>}</article>
}
const SYNC_INTERVAL=4000;
const validFeed=d=>{
 if(!Array.isArray(d.items)||d.items.some(p=>!p||typeof p.id!=='string'||typeof p.username!=='string'||!Array.isArray(p.likes)||!Array.isArray(p.comments)))throw new Error('Invalid feed response. Try again.');
 return d;
};
const getFeed=async cursor=>validFeed(await request('/posts'+(cursor?'?before='+encodeURIComponent(cursor):'')));
const mergePosts=(old,items)=>{const ids=new Set(items.map(p=>p.id));return [...items,...old.filter(p=>!ids.has(p.id))];};

export function App(){
 const [session,setSession]=useState(restore),[modal,setModal]=useState(null),[posts,setPosts]=useState([]),[next,setNext]=useState(null),[loading,setLoading]=useState(false),[error,setError]=useState('');
 const updateSession=(s)=>{save(s);setSession(s);};
 const snapshot=useRef({posts:[],next:null}),loadingRef=useRef(false),syncing=useRef(false),revision=useRef(0),writes=useRef(0),mounted=useRef(false);
 function replace(items,cursor){
  snapshot.current={posts:items,next:cursor};setPosts(items);setNext(cursor);
 }
 function applyPost(post,prepend=false){
  revision.current++;
  const current=snapshot.current;
  replace(prepend?mergePosts(current.posts,[post]):current.posts.map(p=>p.id===post.id?post:p),current.next);
 }
 async function load(cursor=null){
  if(loadingRef.current)return;
  loadingRef.current=true;revision.current++;setLoading(true);setError('');
  try{
   const d=await getFeed(cursor),current=snapshot.current;
   if(!mounted.current)return;
   replace(cursor?[...current.posts,...d.items.filter(i=>!current.posts.some(x=>x.id===i.id))]:d.items,d.next);
  }catch(e){if(mounted.current)setError(e.message);}finally{loadingRef.current=false;if(mounted.current)setLoading(false);}
 }
 async function refresh(){
  if(!mounted.current||document.hidden||loadingRef.current||syncing.current||writes.current)return;
  syncing.current=true;
  const start=revision.current,previous=snapshot.current,tail=previous.posts.at(-1)?.id;
  try{
   let cursor=null,items=[],seen=new Set(),reached=false;
   // Refresh the visible window (not just the first page). Bound the work per tick.
   for(let page=0;page<4;page++){
    const d=await getFeed(cursor);
    if(!mounted.current||revision.current!==start||writes.current||loadingRef.current)return;
    for(const p of d.items)if(!seen.has(p.id)){seen.add(p.id);items.push(p);}
    cursor=d.next;
    if(!tail||seen.has(tail)||!cursor){reached=true;break;}
   }
   // Preserve manually-loaded older posts if the bounded refresh hasn't reached them.
   const merged=reached?items:mergePosts(previous.posts,items);
   const nextCursor=reached?cursor:previous.next;
   if(JSON.stringify(merged)!==JSON.stringify(previous.posts)||nextCursor!==previous.next)replace(merged,nextCursor);
   setError('');
  }catch{/* A transient background failure must not erase the existing feed. */}
  finally{syncing.current=false;}
 }
 useEffect(()=>{
  mounted.current=true;load();if(session?.token)request('/me',{token:session.token}).catch(e=>{if(e.status===401)updateSession(null);});
  const timer=setInterval(refresh,SYNC_INTERVAL);
  const onFocus=()=>{if(!document.hidden)refresh();};
  document.addEventListener('visibilitychange',onFocus);window.addEventListener('focus',onFocus);
  return()=>{mounted.current=false;clearInterval(timer);document.removeEventListener('visibilitychange',onFocus);window.removeEventListener('focus',onFocus);};
 },[]);
 const login=()=>setModal('login');
 async function act(path,method,body){
  revision.current++;writes.current++;
  try{return await request(path,{method,body,token:session?.token});}
  catch(e){if(e.status===401){updateSession(null);login();}throw e;}
  finally{writes.current--;revision.current++;}
 }
 return <><header><div className="top"><a className="brand" href="./"><span>✦</span> sidewalk<i>.</i></a><div className="row">{session?<><span className="account">@{session.user.username}</span><button className="outline" onClick={()=>updateSession(null)}>Sign out</button></>:<><button className="plain" onClick={login}>Sign in</button><button className="primary" onClick={()=>setModal('signup')}>Join</button></>}</div></div></header>
 <main><aside><div className="eyebrow">THE NEIGHBORHOOD</div><h1>Good things<br/>are shared<span>.</span></h1><p>A small corner of the internet for everyday stories, snapshots, and conversations.</p><div className="side-note"><b>01 / Community feed</b><p>Browse freely. Sign in when you’re ready to share or join the conversation.</p></div></aside><section className="feed" aria-label="Community feed"><Composer session={session} act={act} requireSignIn={login} onPost={p=>applyPost(p,true)}/><div className="feed-heading"><h2>Latest posts</h2><span>Newest first</span></div>{error&&<div className="card error" role="alert">{error} <button className="plain" onClick={()=>load()}>Try again</button></div>}{loading&&!posts.length&&<p role="status">Loading feed…</p>}{!loading&&!posts.length&&!error&&<div className="card empty"><strong>It’s quiet here for now.</strong><p>Be the first to share a post.</p></div>}{posts.map(p=><Post key={p.id} post={p} session={session} act={act} requireSignIn={login} onUpdate={newPost=>applyPost(newPost)}/>)}{next&&<button className="outline more" disabled={loading} onClick={()=>load(next)}>{loading?'Loading…':'Load older posts'}</button>}</section></main><footer>Sidewalk · A small community feed</footer>{modal&&<Auth mode={modal} onClose={()=>setModal(null)} onSuccess={s=>{updateSession(s);setModal(null);}}/>}</>
}
const root=document.getElementById('root');if(root)createRoot(root).render(<App/>);
