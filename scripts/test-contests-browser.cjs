// Isolated loopback acceptance; never run against production.
const {app,BrowserWindow,session}=require('electron');
const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');
const base=process.env.CONTEST_PREVIEW_URL||'http://127.0.0.1:18091';
if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(base))throw Error('Only isolated loopback previews are allowed');
const out=path.resolve('.local/contest-acceptance');fs.mkdirSync(out,{recursive:true});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
class Client{
 constructor(){this.cookies=new Map();this.csrf=''}
 async request(p,body,method='POST'){
  const r=await fetch(base+p,{method:body===undefined?'GET':method,headers:{Origin:base,'Content-Type':'application/json',Cookie:[...this.cookies].map(([k,v])=>k+'='+v).join('; '),'X-Contest-CSRF':this.csrf},body:body===undefined?undefined:JSON.stringify(body)});
  for(const c of r.headers.getSetCookie()){const [k,v]=c.split(';')[0].split('=');this.cookies.set(k,v)}
  const d=await r.json();if(!r.ok||d.success===false)throw Error(r.status+' '+p+' '+JSON.stringify(d));return d.data??d;
 }
 async boot(){const d=await this.request('/api/contests/v1/bootstrap');this.csrf=d.csrf;return this}
 api(p,b,m){return this.request('/api/contests/v1/'+p,b,m)}
}
app.whenReady().then(async()=>{
 const errors=[];const network=[];const win=new BrowserWindow({show:false,width:1440,height:1000,webPreferences:{sandbox:true,contextIsolation:true,backgroundThrottling:false,offscreen:true}});win.webContents.on('console-message',(_e,level,msg)=>{if(level===3)errors.push(msg)});session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(d,cb)=>{if(!d.url.startsWith(base+'/')){network.push(d.url);cb({cancel:true})}else cb({})});
 const js=s=>win.webContents.executeJavaScript(s);
 async function until(s){for(let i=0;i<100;i++){if(await js(s))return;await wait(100)}throw Error('UI timed out: '+s+' '+await js('document.body.innerText'))}
 async function view(url,selector){await win.loadURL(base+url);await until(`!!document.querySelector(${JSON.stringify(selector)})`);await wait(350)}
 try{
  const manager=await new Client().boot();await manager.request('/api/auth.php?action=login_local',{username:'contest-preview',password:'preview-local-2026'});
  for(const [name,value]of manager.cookies)await session.defaultSession.cookies.set({url:base,name,value});
  await view('/admin/contests/index.html?club_id=1&country=china','.editor');
  await js(`(()=>{let l=[...document.querySelectorAll('label')].find(l=>l.textContent.trim()==='活动名称');const i=l.querySelector('input');i.value='浏览器创建验收';i.dispatchEvent(new Event('input',{bubbles:true}));[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='保存设置').click()})()`);
  await until(`document.querySelectorAll('.event-item').length>0`);console.log('PASS real UI create');
  const cases=[];
  for(const [kind,mode,n]of [['moe','votes',4],['twelve','votes',12],['twelve','score',12]]){
   let e=await manager.api('events',{title:kind==='moe'?'萌战验收活动':mode==='score'?'十二器评分制验收活动':'十二器票数制验收活动',club_id:1,country:'china',type:kind,rules:{mode,identity:'anonymous',count:n,max_select:3,nomination_limit:5,visibility:'round_end',members_only:false},round_seconds:60,deadline:Math.floor(Date.now()/1000)+10});
   for(let i=0;i<n;i++)e=await manager.api('events/'+e.id+'/entries',{version:e.version,entry:{title:`本地验收${kind==='moe'?'角色':'作品'} ${i+1}`,sources:[]}});
   e=await manager.api('events/'+e.id+'/settings',{version:e.version,title:e.title,description:'隔离数据库合成验收数据',rules:e.rules,round_seconds:60,deadline:Math.floor(Date.now()/1000)+5});
   // Publish through the actual Svelte management UI, not a fixture endpoint.
   await view('/admin/contests/index.html?club_id=1&country=china&event='+e.id,'.editor');await js(`[...document.querySelectorAll('.tabs button')].find(b=>b.textContent==='发布').click()`);await js(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='发布并开启提名').click()`);await until(`document.querySelector('dialog').open`);await js(`[...document.querySelectorAll('dialog button')].find(b=>b.textContent.trim()==='发布并开启提名').click()`);await until(`document.querySelector('.stage-banner')?.innerText.includes('提名')`);
   e=await manager.api('events/'+e.id+'/manage');assert.equal(e.status,'active');cases.push({kind,mode,e});
   for(const width of [390,768,1440]){win.setContentSize(width,1000);await wait(80);assert.equal(await js('document.documentElement.scrollWidth>innerWidth+1'),false,'manager overflow '+width)}
  }
  console.log('PASS publish all three real activities');
  const actors=[];for(let i=0;i<28;i++)actors.push(await new Client().boot());
  for(let phase=0;phase<5;phase++){
   const pending=cases.filter(c=>c.e.status!=='completed');if(!pending.length)break;
   const deadline=Math.max(...pending.map(c=>c.e.stages.find(s=>s.id===c.e.current).deadline));let delay=deadline*1000-Date.now()+150;
   if(delay>0){console.log('WAIT deadline',phase,Math.ceil(delay/1000),'seconds');while(delay>0){await wait(Math.min(delay,30000));delay=deadline*1000-Date.now()+150}}
   for(const c of pending){let e=await manager.api('events/'+c.e.id+'/manage');e=await manager.api('events/'+e.id+'/confirm',{version:e.version});if(e.status==='completed'){assert.equal(e.results.length,c.kind==='moe'?3:12);c.e=e;console.log('PASS completed',c.kind,c.mode);continue}
    let st=e.stages.find(s=>s.id===e.current);assert.equal(st.status,'ready');e=await manager.api('events/'+e.id+'/open',{version:e.version});st=e.stages.find(s=>s.id===e.current);
    // A real browser joins and submits in the public page at every stage.
    await view('/contests/'+e.slug+'/','.public-page');if(await js(`!![...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='确认参与')`)){await js(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='确认参与').click()`);await until(`document.querySelector('.snackbar')?.innerText.includes('可以参与')`)}
    if(st.kind==='nomination')throw Error('unexpected nomination');
    const u=st.units[0];if(u.entries.length>1){if(u.score_mode){await js(`document.querySelectorAll('.score-label select').forEach((s,i)=>{s.value=String(10-i%10);s.dispatchEvent(new Event('change',{bubbles:true}))})`)}else{await js(`[...document.querySelectorAll('.ballot-copy button')].find(b=>b.textContent.trim()==='选择').click()`)}await js(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='确认提交').click()`);await until(`document.querySelector('.snackbar')?.innerText.includes('提交已确认')`)}
    // Restore a clean, deterministic vote from that same browser identity using
    // its existing session; all additional actors use normal participation APIs.
    const browserJar=await session.defaultSession.cookies.get({url:base+'/api/contests/v1/'});const browser=new Client();for(const k of browserJar)browser.cookies.set(k.name,k.value);await browser.boot();
    e=await manager.api('events/'+e.id+'/manage');
    for(const u of st.units){if(u.entries.length===1)continue;
     const write=async(client,values)=>{const current=await client.api('events/'+e.id);const result=await client.api('events/'+e.id+'/ballot',{version:current.version,stage_id:st.id,unit_id:u.id,key:crypto.randomUUID(),values},'PUT');e.version=result.version};
     if(u.score_mode){const a={},b={};u.entries.forEach((id,i)=>{const total=20-i;a[id]=Math.ceil(total/2);b[id]=Math.floor(total/2)});await write(browser,a);await actors[0].api('events/'+e.id+'/participation',{});await write(actors[0],b)}
     else if(u.full_rank){const bins=Array.from({length:26},()=>({}));u.entries.forEach((id,i)=>{const candidates=bins.map((v,j)=>({v,j,n:Object.keys(v).length})).sort((a,b)=>a.n-b.n);for(let k=0;k<u.entries.length-i;k++)candidates[k].v[id]=1});await write(browser,bins[0]);for(let i=1;i<bins.length;i++){if(!Object.keys(bins[i]).length)continue;await actors[i].api('events/'+e.id+'/participation',{});await write(actors[i],bins[i])}}
     else await write(browser,{[u.entries[0]]:1});
    }
    c.e=await manager.api('events/'+e.id+'/manage');
    for(const width of [390,768,1440]){win.setContentSize(width,1100);await view('/contests/'+e.slug+'/','.public-page');assert.equal(await js('document.documentElement.scrollWidth>innerWidth+1'),false,'public overflow '+width);const shot=await win.webContents.capturePage();fs.writeFileSync(path.join(out,`${c.kind}-${c.mode}-${st.kind}-${width}.png`),shot.toPNG())}
    console.log('PASS phase',phase,c.kind,c.mode,st.kind);
   }
  }
  assert(cases.every(c=>c.e.status==='completed'),'incomplete workflow');assert.equal(errors.length,0,errors.join('\n'));assert.equal(network.length,0,network.join('\n'));
  fs.writeFileSync(path.join(out,'result.json'),JSON.stringify({status:'passed',flows:cases.map(c=>({type:c.kind,mode:c.mode,id:c.e.id,results:c.e.results.length})),widths:[390,768,1440],consoleErrors:errors,externalRequests:network},null,2));console.log('ALL REAL BACKEND AND BROWSER FLOWS PASSED');app.quit();
 }catch(e){console.error(e);console.error(await js('document.body.innerText').catch(()=>''));app.exit(1)}
});
