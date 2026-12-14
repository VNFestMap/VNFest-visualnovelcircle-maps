const {app,BrowserWindow,session,net}=require('electron');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const base=process.env.CONTEST_PREVIEW_URL||'http://127.0.0.1:18095';
if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(base))throw Error('Isolated loopback only');
const out=path.resolve('.local/contest-immersive-20261107/browser');fs.mkdirSync(out,{recursive:true});app.setPath('userData',path.resolve('.local/contest-immersive-20261107/browser-profile'));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
class Client{
 constructor(){this.jar=new Map();this.csrf=''}
 async req(p,b){const res=await fetch(base+p,{method:b===undefined?'GET':'POST',headers:{Origin:base,'Content-Type':'application/json',Cookie:[...this.jar].map(([k,v])=>k+'='+v).join('; '),'X-Contest-CSRF':this.csrf},body:b===undefined?undefined:JSON.stringify(b)});for(const c of res.headers.getSetCookie()){const [k,v]=c.split(';')[0].split('=');this.jar.set(k,v)}const d=await res.json();assert(res.ok&&d.success!==false,JSON.stringify(d));return d.data??d}
 api(p,b){return this.req('/api/contests/v1/'+p,b)}
}
app.whenReady().then(async()=>{
 const win=new BrowserWindow({show:false,width:1440,height:1000,webPreferences:{sandbox:true,contextIsolation:true,offscreen:true,backgroundThrottling:false}}),js=s=>win.webContents.executeJavaScript(s,true),frame=s=>js(`(()=>{const d=document.querySelector('iframe').contentDocument,w=document.querySelector('iframe').contentWindow;return (${s})})()`);
 const checks=[],errors=[];win.webContents.on('console-message',(_e,l,m)=>{if(l===3&&!m.includes('503'))errors.push(m)});
 async function until(s){for(let i=0;i<120;i++){if(await js(s))return;await sleep(100)}throw Error('Timed out '+s)}
 async function shot(name){fs.writeFileSync(path.join(out,name+'.png'),(await win.webContents.capturePage()).toPNG())}
 let mock='live',fixture=[],pendingResolve,managerFixture=null,mocksInstalled=false;
 async function installMocks(){if(mocksInstalled)return;mocksInstalled=true;await session.defaultSession.protocol.handle('http',async request=>{
  const u=new URL(request.url);
  if(managerFixture&&u.origin===base&&u.pathname===`/api/contests/v1/events/${managerFixture.id}/manage`&&request.method==='GET')return new Response(JSON.stringify({success:true,data:managerFixture}),{headers:{'Content-Type':'application/json'}});
  if(u.origin===base&&u.pathname==='/api/contests/v1/events'&&request.method==='GET'&&!u.searchParams.has('manage')&&mock!=='live'){
   if(mock==='loading')await new Promise(r=>pendingResolve=r);
   return new Response(JSON.stringify(mock==='failure'?{success:false,message:'不可用'}:{success:true,data:fixture}),{status:mock==='failure'?503:200,headers:{'Content-Type':'application/json'}})
  }
  return net.fetch(request,{bypassCustomProtocolHandlers:true})
 });}
 try{
  const c=new Client();c.csrf=(await c.api('bootstrap')).csrf;await c.req('/api/auth.php?action=login_local',{username:'contest-preview',password:'preview-local-2026'});
  for(const [name,value]of c.jar)await session.defaultSession.cookies.set({url:base,name,value});
  await win.loadURL(base+'/admin/club_manager.html?tab=vote_projects');await until(`!!document.querySelector('.cm-club-select .ant-select-selector')`);
  await js(`document.querySelector('.cm-club-select .ant-select-selector').dispatchEvent(new MouseEvent('mousedown',{bubbles:true}))`);
  await until(`!![...document.querySelectorAll('.ant-select-item-option')].find(e=>/本地预览同好会|VNFest 同好会/.test(e.innerText))`);
  await js(`[...document.querySelectorAll('.ant-select-item-option')].find(e=>/本地预览同好会|VNFest 同好会/.test(e.innerText)).click()`);
  await until(`!!document.querySelector('iframe')?.contentDocument.querySelector('.editor')`);
  await frame(`d.querySelector('.list-head button').click()`);await sleep(100);
  for(const type of ['moe','twelve']){
   await frame(`(()=>{const e=d.querySelector('#manage-section-basic select');e.value='${type}';e.dispatchEvent(new w.Event('change',{bubbles:true}));const n=d.querySelector('#manage-section-basic input');n.value='连续编辑${type==='moe'?'萌战':'十二器'}';n.dispatchEvent(new w.Event('input',{bubbles:true}));return true})()`);
   for(const width of [390,768,1080,1440]){
    win.setContentSize(width,1000);await sleep(160);
    assert.equal(await frame(`d.querySelectorAll('.appbar,.chapter-nav').length`),0,'duplicate embedded header/left settings');
    assert.equal(await frame(`d.querySelectorAll('.integrated-tabs [role=tab]').length`),6,'top-level settings tabs');
    assert.equal(await frame(`d.querySelectorAll('[data-manage-section]:not([hidden])').length`),1,'one active panel');
    assert.equal(await frame(`d.querySelectorAll('[data-manage-section]').length`),6);
    assert.equal(await frame(`d.querySelectorAll('.integrated-save button').length`),1);
    assert.equal(await js(`document.documentElement.scrollWidth>innerWidth+1`),false);
    assert.equal(await frame(`d.documentElement.scrollWidth>w.innerWidth+1`),false);
    assert.equal(await js(`document.documentElement.scrollHeight>innerHeight+2`),false,'outer vertical overflow');
    await shot('embedded-'+type+'-'+width);checks.push({type,width,sections:6});
   }
  }
  for(let i=0;i<30;i++){await frame(`d.querySelectorAll('.integrated-tabs [role=tab]')[${i%6}].click()`);await sleep(12)}
  assert.equal(await frame(`d.querySelector('#manage-section-basic input').value`),'连续编辑十二器');
  await js(`document.documentElement.dataset.theme='dark'`);await until(`document.querySelector('iframe').contentDocument.documentElement.dataset.theme==='dark'`);await shot('embedded-dark');
  await js(`document.documentElement.dataset.theme='light'`);await until(`document.querySelector('iframe').contentDocument.documentElement.dataset.theme==='light'`);
  await frame(`w.dispatchEvent(new w.MessageEvent('message',{origin:w.location.origin,source:w,data:{type:'vnfest:contest:theme',theme:'dark'}}))`);assert.equal(await frame(`d.documentElement.dataset.theme`),'light','untrusted theme source');
  await win.webContents.debugger.attach('1.3');await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  await frame(`d.querySelector('#manage-basic').click()`);await sleep(30);
  await frame(`d.querySelector('#manage-basic').dispatchEvent(new w.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}))`);await sleep(60);
  assert.equal(await frame(`d.querySelector('.integrated-tabs [aria-selected=true]').textContent`),'参与规则');
  await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia',{features:[]});win.webContents.debugger.detach();checks.push({tabs:'30 switches, draft retained, keyboard and reduced motion',theme:'light-dark-live-sync-source-boundary'});
  await frame(`d.querySelector('#manage-entries').click()`);await sleep(150);
  assert.equal(await frame(`d.querySelector('#manage-section-basic input').value`),'连续编辑十二器');
  assert.equal(await frame(`d.querySelector('.integrated-tabs [aria-selected=true]')?.textContent`),'名单');
  await frame(`d.querySelector('.integrated-save button').click()`);await until(`!!document.querySelector('iframe').contentDocument.body.innerText.includes('设置已保存')`);
  const id=await frame(`new URL(d.querySelector('.manager-heading a').href).searchParams.get('event')`);const created=await c.api('events/'+id+'/manage');assert.equal(created.title,'连续编辑十二器');
  assert(!(await c.api('events')).some(e=>e.id===created.id),'draft public');
  await frame(`d.querySelector('#manage-publish').click()`);await frame(`[...d.querySelectorAll('#manage-section-publish button')].find(b=>b.textContent.trim()==='发布并开启提名').click()`);
  await until(`document.querySelector('iframe').contentDocument.querySelector('dialog').open`);
  await frame(`[...d.querySelectorAll('dialog button')].find(b=>b.textContent.trim()==='发布并开启提名').click()`);
  await until(`document.querySelector('iframe').contentDocument.body.innerText.includes('操作已完成')`);
  assert((await c.api('events')).some(e=>e.id===created.id),'published missing');checks.push({realFlow:'create-save-publish-public-list'});
  await frame(`(()=>{d.querySelector('#manage-basic').click();d.querySelector('#manage-section-basic textarea').style.height='1200px';d.querySelector('.integrated-panels').scrollTop=500;d.querySelector('.list-head button').click();return true})()`);await sleep(100);
  assert.equal(await frame(`d.querySelector('.integrated-panels').scrollTop`),0,'new activity retained old scroll');
  await frame(`(()=>{d.querySelector('.integrated-panels').scrollTop=500;d.querySelector('[data-event-id="${created.id}"]').click();return true})()`);await until(`document.querySelector('iframe').contentDocument.querySelector('.manager-heading h1').textContent==='连续编辑十二器'`);
  assert.equal(await frame(`d.querySelector('.integrated-panels').scrollTop`),0,'activity switch retained old scroll');await frame(`d.querySelector('#manage-section-basic textarea').style.height=''`);checks.push({activitySwitch:'new and existing reset panel scroll'});
  await installMocks();managerFixture=await c.api('events/'+created.id+'/manage');managerFixture.entries=Array.from({length:150},(_,i)=>({id:'layout-'+i,title:'作品 '+String(i+1).padStart(3,'0')+' · 较长作品名称的显示与换行',sources:[],status:'active'}));
  await frame(`w.location.href='/admin/contests/index.html?club_id=1&country=china&event=${created.id}'`);await until(`document.querySelector('iframe').contentDocument.querySelectorAll('.entry-row').length===48`);
  await frame(`d.querySelector('#manage-entries').click()`);await frame(`d.querySelector('.entry-row input').click()`);
  await frame(`(()=>{const n=d.querySelector('.entry-filter input[type=search]');n.value='作品 001';n.dispatchEvent(new w.Event('input',{bubbles:true}));return true})()`);await sleep(50);
  for(let i=0;i<30;i++){await frame(`d.querySelectorAll('.integrated-tabs [role=tab]')[${i%6}].click()`);await sleep(8)}await frame(`d.querySelector('#manage-entries').click()`);
  assert.equal(await frame(`d.querySelector('.entry-filter input[type=search]').value`),'作品 001');assert.equal(await frame(`d.querySelector('.entry-row input').checked`),true);
  await frame(`(()=>{const n=d.querySelector('.entry-filter input[type=search]');n.value='';n.dispatchEvent(new w.Event('input',{bubbles:true}));return true})()`);await sleep(50);
  for(const width of [390,768,1080,1440]){win.setContentSize(width,800);await sleep(100);assert.equal(await frame(`d.querySelectorAll('.entry-row').length`),48);assert.equal(await frame(`d.documentElement.scrollWidth>w.innerWidth+1`),false);await shot('large-entries-'+width)}managerFixture=null;checks.push({largeEntries:150,mounted:48,preserved:'search and selection across 30 switches'});
  await win.loadURL(base+'/column/?tab=activity');await until(`!!document.querySelector('.pt-contest-section')`);
  await until(`!![...document.querySelectorAll('.pt-contest-section a')].find(a=>a.textContent.includes('连续编辑十二器'))`);checks.push({realActivityCenter:true});
  await installMocks();for(const state of ['loading','empty','failure','success']){
   mock=state==='empty'?'success':state;fixture=state==='success'?[{id:'fixture',slug:'fixture',title:'作品评选',type:'twelve',club_name:'同好会',status:'active'}]:[];
   await win.loadURL(base+'/column/?tab=activity');await until(`!!document.querySelector('.pt-contest-types')`);
   assert.equal(await js(`document.querySelectorAll('.pt-contest-types a').length`),2);
   assert.equal(await js(`document.querySelectorAll('.pt-activity-grid:not(.pt-contest-types) .pt-activity-card').length>=6`),true);
   if(state==='loading'){await until(`document.querySelector('.pt-contest-section').innerText.includes('正在加载活动')`);mock='success';pendingResolve?.()}
   else await until(`!document.querySelector('.pt-contest-section [role=status]')`);
   if(state==='empty')assert(await js(`document.querySelector('.pt-contest-section').innerText.includes('暂无已发布活动')`));
   if(state==='failure'){assert(await js(`!!document.querySelector('.pt-contest-section [role=alert]')`));mock='success';await js(`document.querySelector('.pt-contest-section [role=alert] button').click()`);await until(`document.querySelector('.pt-contest-section').innerText.includes('暂无已发布活动')`)}
   for(const width of [390,768,1080,1440]){win.setContentSize(width,1000);await sleep(80);assert.equal(await js(`document.documentElement.scrollWidth>innerWidth+1`),false);await shot('activity-'+state+'-'+width)}
   checks.push({activityState:state});
  }
  mock='live';await win.loadURL(base+'/contests/?type=twelve');await until(`!!document.querySelector('.public-type-filter button.active')`);
  assert.equal(await js(`document.querySelector('.public-type-filter button.active').textContent`),'十二器');
  await js(`document.querySelectorAll('.public-type-filter button')[1].click()`);await until(`location.search==='?type=moe'`);win.webContents.navigationHistory.goBack();await until(`document.querySelector('.public-type-filter button.active')?.textContent==='十二器'`);
  await new Promise(resolve=>{win.webContents.once('did-finish-load',resolve);win.webContents.reload()});await until(`document.querySelector('.public-type-filter button.active')?.textContent==='十二器'`);checks.push({typeURL:'filter-back-refresh'});
  assert.equal(errors.length,0,errors.join('\n'));fs.writeFileSync(path.join(out,'result.json'),JSON.stringify({status:'passed',checks,consoleErrors:errors},null,2));console.log('INTEGRATED ACCEPTANCE PASSED',checks.length);app.quit();
 }catch(e){console.error(e);console.error(await js("document.querySelector('iframe')?.contentDocument.body.innerText.slice(0,1500)||document.body.innerText.slice(0,700)"));await shot('failure');app.exit(1)}
});
