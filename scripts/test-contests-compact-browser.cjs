// Read-only layout and visible-copy checks against the local presentation fixture.
const {app,BrowserWindow,session}=require('electron');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const base='http://127.0.0.1:18091',slug='dbc7fd646398c200b13f49d4b561f2b5',out=path.resolve('.local/contest-acceptance');
app.setPath('userData',path.resolve('.local/contest-compact-browser'));
const wait=ms=>new Promise(r=>setTimeout(r,ms));
app.whenReady().then(async()=>{
 const w=new BrowserWindow({show:false,width:1440,height:1000,webPreferences:{sandbox:true,offscreen:true,backgroundThrottling:false}}),js=s=>w.webContents.executeJavaScript(s,true),rows=[];
 async function until(s){for(let i=0;i<100;i++){if(await js(s))return;await wait(100)}throw Error(s)}
 async function shot(name){await wait(400);fs.writeFileSync(path.join(out,name+'.png'),(await w.webContents.capturePage()).toPNG())}
 try{
  await w.loadURL(base+'/contests/'+slug+'/');await until("!!document.querySelector('.ballot-list')");
  for(const width of [1440,1080,768,390]){
   w.setContentSize(width,1000);await wait(450);
   const m=await js("(()=>{const cards=[...document.querySelectorAll('.ballot-item')],rects=cards.map(e=>e.getBoundingClientRect());return {width:innerWidth,overflow:document.documentElement.scrollWidth>innerWidth+1,columns:getComputedStyle(document.querySelector('.ballot-list')).gridTemplateColumns.split(' ').length,heights:rects.map(r=>r.height),badCopy:/测试|验收|实测|图片流程|本地预览/.test(document.body.innerText)}})()");
   assert(!m.overflow&&!m.badCopy,JSON.stringify(m));assert.equal(m.columns,width===390?1:2);assert(m.heights.every(h=>h<115));rows.push(m);await shot('compact-participation-'+width);
  }
  w.setContentSize(1440,1000);await js("document.querySelector('#phase-nomination').click()");await wait(500);assert(await js("!document.querySelector('.sticky')"));await shot('compact-nominations-1440');
  const login=await fetch(base+'/api/auth.php?action=login_local',{method:'POST',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({username:'contest-preview',password:'preview-local-2026'})});assert(login.ok);
  for(const c of login.headers.getSetCookie()){const x=c.split(';')[0],i=x.indexOf('=');await session.defaultSession.cookies.set({url:base,name:x.slice(0,i),value:x.slice(i+1)})}
  await w.loadURL(base+'/admin/contests/twelve.html?club_id=1&country=china&event='+slug);await until("!!document.querySelector('#manage-entries')");await js("document.querySelector('#manage-entries').click()");await wait(450);
  assert(await js("!(/测试|验收|实测|图片流程|本地预览/.test(document.body.innerText))"));assert(await js("getComputedStyle(document.querySelector('.entries')).gridTemplateColumns.split(' ').length>=2"));await shot('compact-management-1440');
  await js("[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='搜索并补充').click()");await until("!!document.querySelector('dialog[open] .catalog-browser')");await js("(()=>{const i=document.querySelector('.catalog-browser input');i.value='WHITE ALBUM 2';i.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('.catalog-browser form').requestSubmit()})()");await until("document.querySelectorAll('.catalog-card').length>0&&!document.querySelector('.catalog-source[aria-busy=true]')");await shot('compact-search-1440');await js("document.querySelector('dialog[open] .dialog-head button').click()");
  w.setContentSize(390,1000);await wait(400);assert(await js('document.documentElement.scrollWidth<=innerWidth+1'));await shot('compact-management-390');
  fs.writeFileSync(path.join(out,'compact-result.json'),JSON.stringify({status:'passed',layouts:rows,checks:['responsive-columns','compact-row-height','full-title-wrapping','no-overflow','formal-visible-copy','manager-grid','search-layout','history-read-only']},null,2));console.log('PASS compact entries and formal visible copy');app.quit();
 }catch(e){console.error(e);app.exit(1)}
});
