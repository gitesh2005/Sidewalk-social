import React from 'react';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {render,screen,fireEvent,waitFor,cleanup,within} from '@testing-library/react';
import {App} from '../src.jsx';
const session={token:'token-demo',user:{id:'123',username:'Alice'}};
const png=new Uint8Array([137,80,78,71,13,10,26,10]);
const make=(id,text,extra={})=>({id:String(id),username:'Alice',text,image:null,createdAt:'2026-12-19T00:00:00Z',likes:[],comments:[],...extra});
function mockApi({posts=[],older=[],badFeed=false,feedFails=0,likeFails=false,loginFails=false,expired=false}={}){
 const data=structuredClone(posts);let seq=10;
 const api=vi.fn(async(url,options)=>{
  const u=new URL(url,'http://localhost'),path=u.pathname.slice(4),body=options.body?JSON.parse(options.body):null,method=options.method;
  const answer=(status,json)=>({ok:status>=200&&status<300,status,json:async()=>structuredClone(json)});
  if(path==='/posts'&&method==='GET'){
    if(feedFails-->0)return answer(503,{error:'Feed unavailable'});
    if(badFeed)return answer(200,{wrong:true});
    return answer(200,u.searchParams.has('before')?{items:older,next:null}:{items:data,next:older.length?'cursor':null});
  }
  if(path==='/auth/signup'||path==='/auth/login')return loginFails?answer(401,{error:'Invalid credentials'}):answer(200,session);
  if(path==='/me')return expired?answer(401,{error:'Expired'}):answer(200,session.user);
  if(path==='/posts'&&method==='POST'){const item=make(seq++,body.text,{image:body.image});data.unshift(item);return answer(201,item);}
  const m=/^\/posts\/([^/]+)\/(like|comments)$/.exec(path);if(m){const item=data.find(x=>x.id===m[1]);
    if(m[2]==='like'){if(likeFails)return answer(500,{error:'Like failed'});item.likes=body.liked?['Alice']:[];}else item.comments.push({username:'Alice',text:body.text,id:String(seq++)});return answer(200,item);}
  return answer(404,{error:'Unexpected route'});
 });vi.stubGlobal('fetch',api);return api;
}
beforeEach(()=>{sessionStorage.clear();HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};});
afterEach(()=>{cleanup();vi.unstubAllGlobals();sessionStorage.clear();});
const button=name=>screen.getByRole('button',{name});
const signin=()=>sessionStorage.setItem('sidewalk',JSON.stringify(session));
async function login(signup=false){
 fireEvent.click(button(signup?'Join':'Sign in'));const dialog=screen.getByRole('dialog');
 if(signup)fireEvent.change(within(dialog).getByLabelText('Username'),{target:{value:'Alice'}});
 fireEvent.change(within(dialog).getByLabelText(signup?'Email':'Email or username',{exact:true}),{target:{value:'alice@example.test'}});
 fireEvent.change(within(dialog).getByLabelText('Password'),{target:{value:'password123'}});
 fireEvent.submit(dialog.querySelector('form'));
}
describe('Sidewalk React interface with simulated HTTP API',()=>{
it('public feed, empty state and guest auth gate',async()=>{mockApi();render(<App/>);await screen.findByText('It’s quiet here for now.');fireEvent.click(button('Sign in to post'));expect(screen.getByRole('dialog')).toBeTruthy();fireEvent.click(button('Close'));expect(screen.queryByRole('dialog')).toBeNull();});
it('signup stores valid session and sign-out clears it',async()=>{mockApi();render(<App/>);await login(true);await screen.findByRole('button',{name:'Sign out'});expect(JSON.parse(sessionStorage.getItem('sidewalk')).user.username).toBe('Alice');fireEvent.click(button('Sign out'));expect(sessionStorage.getItem('sidewalk')).toBeNull();});
it('login error is displayed without setting session',async()=>{mockApi({loginFails:true});render(<App/>);await login();await screen.findByText('Invalid credentials');expect(sessionStorage.getItem('sidewalk')).toBeNull();});
it('text-only posting and whitespace validation',async()=>{const api=mockApi();signin();render(<App/>);await screen.findByText('It’s quiet here for now.');expect(button('Publish').disabled).toBe(true);const input=screen.getByLabelText('Post text');fireEvent.change(input,{target:{value:'   '}});expect(button('Publish').disabled).toBe(true);fireEvent.change(input,{target:{value:'Hello'}});fireEvent.click(button('Publish'));await screen.findByText('Hello');expect(input.value).toBe('');expect(api.mock.calls.some(([u,o])=>u.endsWith('/posts')&&o.method==='POST'&&JSON.parse(o.body).text==='Hello')).toBe(true);});
it('image-only and image+text posting with preview',async()=>{const api=mockApi();signin();const {container}=render(<App/>);await screen.findByText('It’s quiet here for now.');const f=container.querySelector('input[type=file]');const img=new File([png],'test.png',{type:'image/png'});fireEvent.change(f,{target:{files:[img]}});await screen.findByAltText('Image preview');fireEvent.click(button('Publish'));await screen.findByAltText('Photo shared by Alice');fireEvent.change(screen.getByLabelText('Post text'),{target:{value:'Caption'}});fireEvent.change(f,{target:{files:[img]}});await screen.findByAltText('Image preview');fireEvent.click(button('Publish'));await screen.findByText('Caption');expect(screen.getAllByAltText('Photo shared by Alice')).toHaveLength(2);let writes=api.mock.calls.filter(([u,o])=>u.endsWith('/posts')&&o.method==='POST').map(([,o])=>JSON.parse(o.body));expect(writes[0].text).toBe('');expect(writes[1].text).toBe('Caption');});
it('wrong image type and oversized file reset stale preview',async()=>{mockApi();signin();const {container}=render(<App/>);const f=container.querySelector('input[type=file]');fireEvent.change(f,{target:{files:[new File([png],'ok.png',{type:'image/png'})]}});await screen.findByAltText('Image preview');fireEvent.change(f,{target:{files:[new File(['svg'],'bad.svg',{type:'image/svg+xml'})]}});expect(screen.queryByAltText('Image preview')).toBeNull();expect(button('Publish').disabled).toBe(true);fireEvent.change(f,{target:{files:[new File([new Uint8Array(512001)],'large.png',{type:'image/png'})]}});expect(screen.getByRole('alert').textContent).toMatch(/500 KB/);expect(button('Publish').disabled).toBe(true);});
it('likes toggle and comments update on screen',async()=>{mockApi({posts:[make(1,'Hello')]});signin();render(<App/>);await screen.findByText('Hello');fireEvent.click(button(/Like · 0/));await waitFor(()=>expect(button(/Like · 1/).disabled).toBe(false));fireEvent.click(button(/Like · 1/));await waitFor(()=>expect(button(/Like · 0/).disabled).toBe(false));fireEvent.click(button(/Comments · 0/));fireEvent.change(screen.getByLabelText('Write a comment'),{target:{value:'Great'}});fireEvent.click(button('Send'));await screen.findByText('Great');expect(button(/Comments · 1/)).toBeTruthy();});
it('failed like rolls back optimistic state',async()=>{mockApi({posts:[make(1,'Hello')],likeFails:true});signin();render(<App/>);await screen.findByText('Hello');fireEvent.click(button(/Like · 0/));await screen.findByText('Like failed');expect(button(/Like · 0/).getAttribute('aria-pressed')).toBe('false');});
it('pagination deduplicates and removes exhausted load control',async()=>{mockApi({posts:[make(1,'First')],older:[make(1,'First'),make(2,'Second')]});render(<App/>);await screen.findByText('First');fireEvent.click(button('Load older posts'));await screen.findByText('Second');expect(screen.getAllByText('First')).toHaveLength(1);expect(screen.queryByRole('button',{name:'Load older posts'})).toBeNull();});
it('feed failure has a working retry',async()=>{mockApi({posts:[make(1,'Recovered')],feedFails:1});render(<App/>);await screen.findByText('Feed unavailable',{exact:false});fireEvent.click(button('Try again'));await screen.findByText('Recovered');});
it('malformed feed caught instead of crashing',async()=>{mockApi({badFeed:true});render(<App/>);await screen.findByText('Invalid feed response. Try again.',{exact:false});});
it('corrupt saved session and expired token never crash the page',async()=>{mockApi({expired:true});signin();let r=render(<App/>);await screen.findByRole('button',{name:'Join'});expect(sessionStorage.getItem('sidewalk')).toBeNull();r.unmount();sessionStorage.setItem('sidewalk','{"bad":true}');render(<App/>);expect(button('Join')).toBeTruthy();expect(sessionStorage.getItem('sidewalk')).toBeNull();});
it('untrusted post body rendered as inert text',async()=>{const evil='<img src=x onerror=alert(1)>';mockApi({posts:[make(1,evil)]});const {container}=render(<App/>);await screen.findByText(evil);expect(container.querySelector('img[src=x]')).toBeNull();});
});

it('refreshes a second session from shared server state without remounting and retains older posts',async()=>{
 const initial=[make(8,'Original'),make(7,'Second')];
 const older=[make(6,'Previously loaded')];
 const mock=mockApi({posts:initial,older});
 const original=mock.getMockImplementation();
 let changed=false;
 mock.mockImplementation(async(url,options)=>{
   if(changed&&options.method==='GET'&&url.endsWith('/posts'))return {ok:true,status:200,json:async()=>({items:[make(9,'New from another browser'),make(8,'Original',{likes:['Bob'],comments:[{id:'c',username:'Bob',text:'External comment'}]}),make(7,'Second')],next:'cursor'})};
   return original(url,options);
 });
 render(<App/>);await screen.findByText('Original');
 fireEvent.click(button('Load older posts'));await screen.findByText('Previously loaded');
 changed=true;
 // Focus restoration triggers the same refresh used by the recurring 4-second timer.
 fireEvent(window,new Event('focus'));
 await screen.findByText('New from another browser');expect(screen.getByText('Previously loaded')).toBeTruthy();
 const card=screen.getByText('Original').closest('article');
 expect(within(card).getByRole('button',{name:/Like · 1/})).toBeTruthy();
 fireEvent.click(within(card).getByRole('button',{name:/Comments · 1/}));
 expect(within(card).getByText('External comment')).toBeTruthy();
 expect(within(card).getByText('@Bob')).toBeTruthy();
});
