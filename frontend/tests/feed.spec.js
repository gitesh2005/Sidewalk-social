import {test,expect} from '@playwright/test';

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0hQAAAAASUVORK5CYII=','base64');
const date='2026-12-19T00:00:00.000Z';
const mk=(id,text,extra={})=>({id:String(id),username:'Alice',text,image:null,createdAt:date,likes:[],comments:[],...extra});
const auth={token:'test-token',user:{id:'a',username:'Alice'}};
async function fake(page,{initial=[],older=[],failFeed=0,failLike=false,failLogin=false,expired=false,malformed=false}={}){
  const posts=structuredClone(initial), calls=[]; let seq=100;
  await page.route('**/api/**',async route=>{
    const req=route.request(),u=new URL(req.url()),path=u.pathname.slice(4),method=req.method();
    const payload=req.postDataJSON?.()??null;calls.push({path,method,payload});
    const reply=(status,json)=>route.fulfill({status,json});
    if(path==='/posts'&&method==='GET'){
      if(failFeed-->0)return reply(503,{error:'Feed is offline'});
      if(malformed)return reply(200,{wrong:'shape'});
      if(u.searchParams.has('before'))return reply(200,{items:older,next:null});
      return reply(200,{items:posts,next:older.length?'cursor':null});
    }
    if(path==='/auth/signup'||path==='/auth/login')return failLogin?reply(401,{error:'Email or password is incorrect.'}):reply(200,auth);
    if(path==='/me')return expired?reply(401,{error:'Expired'}):reply(200,auth.user);
    if(path==='/posts'&&method==='POST'){
      if(!payload.text?.trim()&&!payload.image)return reply(400,{error:'Post is empty'});
      const p=mk(seq++,payload.text,{image:payload.image});posts.unshift(p);return reply(201,p);
    }
    const m=/^\/posts\/([^/]+)\/(like|comments)$/.exec(path);
    if(m){const p=posts.find(p=>p.id===m[1]);
      if(!p)return reply(404,{error:'Not found'});
      if(m[2]==='like'){if(failLike)return reply(500,{error:'Could not update like'});p.likes=payload.liked?['Alice']:[];}
      else p.comments.push({id:String(seq++),username:'Alice',createdAt:date,text:payload.text});
      return reply(m[2]==='like'?200:201,p);
    }
    return reply(404,{error:'Unexpected request'});
  });return calls;
}
async function signed(page){
  await page.addInitScript(s=>sessionStorage.setItem('sidewalk',JSON.stringify(s)),auth);
}
async function login(page,signup=false){
  await page.getByRole('button',{name:signup?'Join':'Sign in',exact:true}).click();
  if(signup)await page.getByLabel('Username',{exact:true}).fill('Alice');
  await page.getByLabel(signup?'Email':'Email or username',{exact:true}).fill('alice@example.test');
  await page.getByLabel('Password',{exact:true}).fill('test-password-123');
  await page.getByRole('dialog').getByRole('button',{name:signup?'Create account':'Sign in',exact:true}).click();
}

test('guest sees feed and empty state; sign-in required before posting',async({page})=>{
  await fake(page);await page.goto('/');
  await expect(page.getByText('It’s quiet here for now.')).toBeVisible();
  await page.getByRole('button',{name:'Sign in to post'}).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button',{name:'Close'}).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
test('signup, session restore, sign out',async({page})=>{
  await fake(page);await page.goto('/');await login(page,true);
  await expect(page.getByRole('button',{name:'Sign out'})).toBeVisible();
  await page.reload();await expect(page.getByRole('button',{name:'Sign out'})).toBeVisible();
  await page.getByRole('button',{name:'Sign out'}).click();await page.reload();
  await expect(page.getByRole('button',{name:'Join'})).toBeVisible();
});
test('login failure shown without fake session',async({page})=>{
  await fake(page,{failLogin:true});await page.goto('/');await login(page);
  await expect(page.getByRole('alert')).toHaveText('Email or password is incorrect.');
  await expect(page.getByRole('dialog')).toBeVisible();
});
test('text only, image only, and text+image publish; blank cannot submit',async({page})=>{
  const calls=await fake(page);await signed(page);await page.goto('/');
  const publish=page.getByRole('button',{name:'Publish'}), textbox=page.getByRole('textbox',{name:'Post text'});
  await expect(publish).toBeDisabled();await textbox.fill('   ');await expect(publish).toBeDisabled();
  await textbox.fill('Hello public feed');await publish.click();await expect(page.getByText('Hello public feed')).toBeVisible();
  await page.locator('input[type=file]').setInputFiles({name:'test.png',mimeType:'image/png',buffer:png});
  await expect(page.getByAltText('Image preview')).toBeVisible();await publish.click();
  await expect(page.getByAltText('Photo shared by Alice')).toHaveCount(1);
  await textbox.fill('Photo with text');await page.locator('input[type=file]').setInputFiles({name:'test.png',mimeType:'image/png',buffer:png});await expect(page.getByAltText('Image preview')).toBeVisible();await publish.click();
  await expect(page.getByText('Photo with text')).toBeVisible();
  await expect(page.getByAltText('Photo shared by Alice')).toHaveCount(2);
  const writes=calls.filter(c=>c.path==='/posts'&&c.method==='POST');expect(writes).toHaveLength(3);expect(writes[0].payload.image).toBeNull();expect(writes[1].payload.text).toBe('');expect(writes[2].payload.image).toMatch(/^data:image\/png;base64,/);
});
test('invalid type and large images rejected, invalid replacement cannot publish old image',async({page})=>{
  await fake(page);await signed(page);await page.goto('/');
  const f=page.locator('input[type=file]');await f.setInputFiles({name:'image.png',mimeType:'image/png',buffer:png});await expect(page.getByAltText('Image preview')).toBeVisible();
  await f.setInputFiles({name:'bad.svg',mimeType:'image/svg+xml',buffer:Buffer.from('<svg/>')});
  await expect(page.getByRole('alert')).toContainText('Choose a PNG');await expect(page.getByAltText('Image preview')).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Publish'})).toBeDisabled();
  await f.setInputFiles({name:'large.png',mimeType:'image/png',buffer:Buffer.alloc(512001)});
  await expect(page.getByRole('alert')).toContainText('under 500 KB');await expect(page.getByRole('button',{name:'Publish'})).toBeDisabled();
});
test('like, unlike and comment update instantly',async({page})=>{
  await fake(page,{initial:[mk(1,'Post') ]});await signed(page);await page.goto('/');
  const like=page.getByRole('button',{name:/Like ·/});await like.click();await expect(like).toContainText('Like · 1');await expect(like).toHaveAttribute('aria-pressed','true');await like.click();await expect(like).toContainText('Like · 0');
  await page.getByRole('button',{name:/Comments ·/}).click();const c=page.getByRole('textbox',{name:'Write a comment'});await c.fill('Great!');await page.getByRole('button',{name:'Send'}).click();await expect(page.getByText('Great!',{exact:true})).toBeVisible();await expect(page.getByRole('button',{name:/Comments ·/})).toContainText('Comments · 1');
});
test('failed optimistic like rolls back and reports error',async({page})=>{
  await fake(page,{initial:[mk(1,'Post')],failLike:true});await signed(page);await page.goto('/');
  const like=page.getByRole('button',{name:/Like ·/});await like.click();await expect(page.getByRole('alert')).toHaveText('Could not update like');await expect(like).toContainText('Like · 0');
});
test('pagination appends older posts without duplicating ids',async({page})=>{
  await fake(page,{initial:[mk(1,'Newest')],older:[mk(1,'Newest'),mk(2,'Older')]});await page.goto('/');
  await page.getByRole('button',{name:'Load older posts'}).click();await expect(page.getByText('Older',{exact:true})).toBeVisible();await expect(page.getByText('Newest',{exact:true})).toHaveCount(1);await expect(page.getByRole('button',{name:'Load older posts'})).toHaveCount(0);
});
test('feed errors and retry',async({page})=>{
  await fake(page,{initial:[mk(1,'Recovered feed')],failFeed:1});await page.goto('/');await expect(page.getByRole('alert')).toContainText('Feed is offline');await page.getByRole('button',{name:'Try again'}).click();await expect(page.getByText('Recovered feed')).toBeVisible();
});
test('invalid server feed shape handled safely',async({page})=>{
  await fake(page,{malformed:true});await page.goto('/');await expect(page.getByRole('alert')).toContainText('Invalid feed response');
});
test('expired session reopens sign-in and corrupt storage does not crash',async({page})=>{
  await fake(page,{expired:true});await signed(page);await page.goto('/');await expect(page.getByRole('button',{name:'Join'})).toBeVisible();
  await page.evaluate(()=>sessionStorage.setItem('sidewalk','{"foo":"bar"}'));await page.goto('/');
  await expect(page.getByRole('button',{name:'Join'})).toBeVisible();
});
test('mobile layout fits 360px and displays HTML input as text',async({page})=>{
  await page.setViewportSize({width:360,height:780});
  await fake(page,{initial:[mk(1,'<img src=x onerror=alert(1)>')]});await page.goto('/');
  await expect(page.getByText('<img src=x onerror=alert(1)>',{exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await page.getByRole('button',{name:'Join',exact:true}).click();await expect(page.getByRole('dialog')).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test('two independent browser sessions sync posts, likes and comments without reload',async({browser})=>{
  test.setTimeout(60000);
  const a=await browser.newContext(),b=await browser.newContext();
  const data=[mk(8,'Most recent'),...Array.from({length:7},(_,i)=>mk(7-i,'Existing '+(7-i)))];
  let seq=20;
  const userA={id:'a',username:'Alice'},userB={id:'b',username:'Bob'};
  async function connect(context,user){
    await context.addInitScript(s=>sessionStorage.setItem('sidewalk',JSON.stringify(s)),{token:'token-'+user.id,user});
    await context.route('**/api/**',async route=>{
      const req=route.request(),u=new URL(req.url()),path=u.pathname.slice(4),method=req.method();
      const payload=req.postDataJSON?.()??null;const reply=(status,json)=>route.fulfill({status,json});
      if(path==='/me')return reply(200,user);
      if(path==='/posts'&&method==='GET'){
        const filtered=u.searchParams.has('before')?data.filter(p=>Number(p.id)<Number(u.searchParams.get('before'))):data;
        const items=filtered.slice(0,6);return reply(200,{items,next:filtered.length>6?items.at(-1).id:null});
      }
      if(path==='/posts'&&method==='POST'){
        const p=mk(seq++,payload.text,{username:user.username,image:payload.image});data.unshift(p);return reply(201,p);
      }
      const m=/^\/posts\/([^/]+)\/(like|comments)$/.exec(path);
      if(m){const p=data.find(p=>p.id===m[1]);
        if(m[2]==='like'){p.likes=p.likes.filter(v=>v!==user.username);if(payload.liked)p.likes.push(user.username);}
        else p.comments.push({id:String(seq++),username:user.username,createdAt:date,text:payload.text});
        return reply(m[2]==='like'?200:201,p);
      }
      return reply(404,{error:'Unexpected route'});
    });
    const page=await context.newPage();await page.goto('/');await expect(page.getByText('Most recent',{exact:true})).toBeVisible();return page;
  }
  try{
    const writer=await connect(a,userA),reader=await connect(b,userB);
    await reader.getByRole('button',{name:'Load older posts'}).click();
    await expect(reader.getByText('Existing 1',{exact:true})).toBeVisible();
    await writer.getByLabel('Post text').fill('Live across browsers');
    await writer.getByRole('button',{name:'Publish'}).click();
    await expect(reader.getByText('Live across browsers',{exact:true})).toBeVisible({timeout:12000});
    await expect(reader.getByText('Existing 1',{exact:true})).toBeVisible();
    const rp=reader.locator('article').filter({hasText:'Live across browsers'}),wp=writer.locator('article').filter({hasText:'Live across browsers'});
    await rp.getByRole('button',{name:/Like ·/}).click();
    await expect(wp.getByRole('button',{name:/Like · 1/})).toBeVisible({timeout:12000});
    await rp.getByRole('button',{name:/Comments ·/}).click();
    await rp.getByLabel('Write a comment').fill('Hello from Bob');
    await rp.getByRole('button',{name:'Send'}).click();
    await expect(wp.getByRole('button',{name:/Comments · 1/})).toBeVisible({timeout:12000});
    await wp.getByRole('button',{name:/Comments ·/}).click();
    await expect(wp.getByText('@Bob',{exact:true})).toBeVisible();await expect(wp.getByText('Hello from Bob',{exact:true})).toBeVisible();
    await rp.getByRole('button',{name:/Like ·/}).click();
    await expect(wp.getByRole('button',{name:/Like · 0/})).toBeVisible({timeout:12000});
  }finally{await a.close();await b.close();}
});

test('login accepts saved username and submits it as the identifier',async({page})=>{
  const calls=await fake(page);await page.goto('/');
  await page.getByRole('button',{name:'Sign in',exact:true}).click();
  const input=page.getByLabel('Email or username',{exact:true});
  await expect(input).toHaveAttribute('autocomplete','username');
  await input.fill('Alice');await page.getByLabel('Password',{exact:true}).fill('test-password-123');
  await page.getByRole('dialog').getByRole('button',{name:'Sign in',exact:true}).click();
  await expect(page.getByRole('button',{name:'Sign out'})).toBeVisible();
  expect(calls.find(c=>c.path==='/auth/login').payload.identifier).toBe('Alice');
});

test('password eye toggles visibility without submitting on signup and login',async({page})=>{
  const calls=await fake(page);await page.goto('/');
  for(const mode of ['Join','Sign in']){
    await page.getByRole('button',{name:mode,exact:true}).click();
    const password=page.getByLabel('Password',{exact:true});await password.fill('example-secret-123');
    await expect(password).toHaveAttribute('type','password');
    await page.getByRole('button',{name:'Show password'}).click();
    await expect(password).toHaveAttribute('type','text');await expect(password).toHaveValue('example-secret-123');
    await page.getByRole('button',{name:'Hide password'}).click();
    await expect(password).toHaveAttribute('type','password');await expect(password).toHaveValue('example-secret-123');
    await page.getByRole('button',{name:'Close'}).click();
  }
  expect(calls.filter(c=>c.path.startsWith('/auth/')&&c.method==='POST')).toHaveLength(0);
});
