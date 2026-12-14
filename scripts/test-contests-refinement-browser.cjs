// Real local APIs and rendered Svelte/React pages only. No production host.
const {app,BrowserWindow,session}=require('electron');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const base='http://127.0.0.1:18091',out=path.resolve('.local/contest-acceptance');
app.setPath('userData',path.resolve('.local/contest-refinement-browser'+(process.argv.includes('--history-only')?'-history':'')));
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
class Client{
 constructor(){this.jar=new Map();this.csrf=''}
 async req(p,body){
  const response=await fetch(base+p,{method:body===undefined?'GET':'POST',headers:{Origin:base,'Content-Type':'application/json',Cookie:[...this.jar].map(([k,v])=>k+'='+v).join('; '),'X-Contest-CSRF':this.csrf},body:body===undefined?undefined:JSON.stringify(body)});
  for(const cookie of response.headers.getSetCookie()){const first=cookie.split(';')[0],at=first.indexOf('=');this.jar.set(first.slice(0,at),first.slice(at+1))}
  const data=await response.json();if(!response.ok||data.success===false)throw Error(response.status+' '+data.message);return data.data??data;
 }
 api(p,body){return this.req('/api/contests/v1/'+p,body)}
 async boot(){this.csrf=(await this.api('bootstrap')).csrf;return this}
}
app.whenReady().then(async()=>{
 const win=new BrowserWindow({show:false,width:1440,height:1000,webPreferences:{sandbox:true,contextIsolation:true,offscreen:true,backgroundThrottling:false}});
 const js=source=>win.webContents.executeJavaScript(source),errors=[];
 win.webContents.on('console-message',(_e,level,message)=>{if(level===3)errors.push(message)});
 async function until(source){for(let i=0;i<100;i++){if(await js(source))return;await wait(100)}throw Error('Timed out: '+source+'\n'+await js('document.body.innerText'))}
 async function view(url,selector='.participation-page'){await win.loadURL(base+url);await until(`!!document.querySelector(${JSON.stringify(selector)})`);await wait(250)}
 async function phase(id){await js(`document.querySelector('#phase-${id}').click()`);await until(`document.querySelector('#phase-${id}').getAttribute('aria-selected')==='true'`);await wait(240)}
 async function capture(name){await wait(250);fs.writeFileSync(path.join(out,name),(await win.webContents.capturePage()).toPNG())}
 async function waitDeadline(deadline){let remaining=deadline*1000-Date.now()+200;while(remaining>0){await wait(Math.min(remaining,10000));remaining=deadline*1000-Date.now()+200}}
 try{
  const manager=await new Client().boot();await manager.req('/api/auth.php?action=login_local',{username:'contest-preview',password:'preview-local-2026'});
  for(const [name,value]of manager.jar)await session.defaultSession.cookies.set({url:base,name,value});
  const completed=JSON.parse(fs.readFileSync(path.join(out,'result.json'),'utf8')).flows.find(x=>x.type==='twelve'&&x.mode==='votes');
  await view('/contests/'+completed.id+'/');
  assert.equal(await js("new URL(location.href).searchParams.get('view')"),'results');
  assert.deepEqual(await js("[...document.querySelectorAll('.phase-tabs [role=tab]')].map(b=>b.textContent.trim())"),['概览','提名','海选','正式投票','结果']);
  await phase('nomination');assert(await js("document.body.innerText.includes('已收录提名')"));assert.equal(await js("!!document.querySelector('.searchbar')"),false);
  await phase('qualify');assert(await js("!!document.querySelector('.unit-panel .row')"));assert.equal(await js("!![...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='确认提交')"),false);
  const historicalURL=await js('location.href');await phase('overview');await js('history.back()');await until("document.querySelector('#phase-qualify').getAttribute('aria-selected')==='true'");
  await js('history.forward()');await until("document.querySelector('#phase-overview').getAttribute('aria-selected')==='true'");await js('history.back()');await until("document.querySelector('#phase-qualify').getAttribute('aria-selected')==='true'");
  await view(new URL(historicalURL).pathname+new URL(historicalURL).search);assert.equal(await js("document.querySelector('#phase-qualify').getAttribute('aria-selected')"),'true');
  await phase('voting');assert.equal(await js("document.querySelectorAll('.round-tabs [role=tab]').length"),2);
  await capture('stages-history-1440.png');console.log('PASS history tabs, URL, reload and back');
  if(process.argv.includes('--history-only')){fs.writeFileSync(path.join(out,'history-result.json'),JSON.stringify({status:'passed',checks:['history-read-only','deep-link-reload','browser-back','browser-forward']},null,2));app.quit();return}

  let event=await manager.api('events',{title:'阶段标签与选择保留验收',club_id:1,country:'china',type:'twelve',rules:{mode:'votes',identity:'anonymous',count:12,max_select:3,nomination_limit:5,visibility:'round_end',members_only:false},round_seconds:60,deadline:Math.floor(Date.now()/1000)+15});
  for(let i=0;i<12;i++)event=await manager.api(`events/${event.id}/entries`,{version:event.version,entry:{title:'界面验收作品 '+(i+1),sources:[]}});
  event=await manager.api(`events/${event.id}/publish`,{version:event.version});
  await view('/contests/'+event.slug+'/');assert.equal(await js("document.querySelector('#phase-nomination').getAttribute('aria-selected')"),'true');
  await phase('voting');assert(await js("document.querySelector('#phase-panel').innerText.includes('尚未开始')"));
  await phase('nomination');await js("[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='确认参与').click()");await until("document.querySelector('.snackbar')?.innerText.includes('可以参与')");
  await waitDeadline(event.stages.find(s=>s.id===event.current).deadline);
  event=await manager.api(`events/${event.id}/confirm`,{version:event.version});event=await manager.api(`events/${event.id}/open`,{version:event.version});
  await view('/contests/'+event.slug+'/');await js("document.querySelector('.ballot-copy button').click()");await phase('overview');await phase('qualify');assert.equal(await js("document.querySelectorAll('.ballot-item.selected').length"),1,'phase navigation lost draft');
  await js("[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='确认提交').click()");await until("document.querySelector('.snackbar')?.innerText.includes('提交已确认')");
  event=await manager.api(`events/${event.id}/manage`);
  console.log('PASS future stage, current default, cross-phase draft and real submit; waiting for qualifying cutoff');
  await waitDeadline(event.stages.find(s=>s.id===event.current).deadline);
  event=await manager.api(`events/${event.id}/confirm`,{version:event.version});event=await manager.api(`events/${event.id}/open`,{version:event.version});
  await view('/contests/'+event.slug+'/');assert.equal(await js("document.querySelector('#phase-voting').getAttribute('aria-selected')"),'true');
  assert.deepEqual(await js("[...document.querySelectorAll('.unit-tabs [role=tab]')].map(b=>b.textContent.trim())"),['第一组','第二组','第三组','第四组']);
  await js("document.querySelector('.ballot-copy button').click()");const first=await js("document.querySelector('.unit-tabs [role=tab]').id");
  await js("document.querySelectorAll('.unit-tabs [role=tab]')[1].click()");await js("document.querySelector('.ballot-copy button').click()");await js(`document.getElementById(${JSON.stringify(first)}).click()`);assert.equal(await js("document.querySelectorAll('.ballot-item.selected').length"),1,'group navigation lost draft');
  await phase('overview');await phase('voting');assert.equal(await js("document.querySelectorAll('.ballot-item.selected').length"),1);
  const selectedURL=await js('location.href');await view(new URL(selectedURL).pathname+new URL(selectedURL).search);assert.equal(await js("document.querySelector('.unit-tabs [aria-selected=true]').id"),first);
  // Reload intentionally discards unsubmitted memory drafts; stage/unit links persist.
  for(const width of [390,768,1440]){win.setContentSize(width,1000);await wait(300);assert.equal(await js('document.documentElement.scrollWidth>innerWidth+1'),false,'stage layout overflow '+width);assert.equal(await js("document.querySelector('.wordmark').getBoundingClientRect().width"),width===390?80:96);await capture('stages-current-'+width+'.png')}
  console.log('PASS group drafts, deep link and responsive SVG');
  event=await manager.api(`events/${event.id}/pause`,{version:event.version,reason:'本地暂停界面验收'});await view('/contests/'+event.slug+'/');assert(await js("document.querySelector('#phase-panel').innerText.includes('已暂停')"));assert.equal(await js("!!document.querySelector('.sticky button')"),false);
  event=await manager.api(`events/${event.id}/resume`,{version:event.version,reason:'继续本地界面验收'});
  event=await manager.api(`events/${event.id}/deadline`,{version:event.version,reason:'本地截止界面验收',deadline:Math.floor(Date.now()/1000)+3});await waitDeadline(event.stages.find(s=>s.id===event.current).deadline);await view('/contests/'+event.slug+'/');assert(await js("document.querySelector('#phase-panel').innerText.includes('已截止')"));assert.equal(await js("!!document.querySelector('.sticky button')"),false);
  await view('/admin/club_manager.html?tab=vote_projects','.ant-select');await js("document.querySelector('.ant-select-selector').dispatchEvent(new MouseEvent('mousedown',{bubbles:true}))");await until("!![...document.querySelectorAll('.ant-select-item-option')].find(e=>e.innerText.match(/本地预览同好会|VNFest 同好会/))");await js("[...document.querySelectorAll('.ant-select-item-option')].find(e=>e.innerText.match(/本地预览同好会|VNFest 同好会/)).click()");await until("!!document.querySelector('iframe')?.contentDocument.querySelector('.editor')");
  for(const mode of ['light','dark']){
   if(await js(`document.documentElement.dataset.theme!==${JSON.stringify(mode)}`))await js("document.querySelector('[aria-label=\"切换主题\"]').click()");
   await until(`document.querySelector('iframe').contentDocument.documentElement.dataset.theme===${JSON.stringify(mode)}`);
   assert(await js("(()=>{const f=document.querySelector('iframe'),r=f.contentDocument.documentElement;return f.contentWindow.getComputedStyle(r).getPropertyValue('--primary').trim()===getComputedStyle(document.documentElement).getPropertyValue('--vn-primary').trim()})()"));
   assert.equal(await js("!!document.querySelector('iframe').contentDocument.querySelector('[aria-label=\"切换明暗主题\"]')"),false);
   await capture('management-theme-'+mode+'-1440.png');
  }
  const initial=await js("document.querySelector('iframe').contentDocument.documentElement.dataset.theme");
  await js("(()=>{const f=document.querySelector('iframe');f.contentWindow.dispatchEvent(new f.contentWindow.MessageEvent('message',{origin:location.origin,source:f.contentWindow,data:{type:'vnfest:contest:theme',theme:'light'}}));f.contentWindow.dispatchEvent(new f.contentWindow.MessageEvent('message',{origin:location.origin,source:window,data:{type:'vnfest:contest:theme',theme:'invalid'}}))})()");assert.equal(await js("document.querySelector('iframe').contentDocument.documentElement.dataset.theme"),initial,'forged theme message accepted');
  await js("document.querySelector('[aria-label=\"切换主题\"]').click()");
  await view('/contests/'+completed.id+'/');
  win.webContents.debugger.attach('1.3');await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled',{enabled:true});await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  await js("document.querySelector('#phase-results').focus()");win.webContents.sendInputEvent({type:'keyDown',keyCode:'Left'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Left'});await until("document.querySelector('#phase-voting').getAttribute('aria-selected')==='true'");assert.equal(await js("getComputedStyle(document.querySelector('.panel-enter')).animationName"),'none');win.webContents.debugger.detach();
  assert.equal(errors.length,0,errors.join('\n'));
  fs.writeFileSync(path.join(out,'refinement-result.json'),JSON.stringify({status:'passed',widths:[390,768,1440],checks:['stage-tabs','future-stage','history-read-only','round-and-unit-tabs','phase-drafts','group-drafts','deep-links','reload','browser-back','paused','deadline','svg-size','embedded-theme-sync','theme-message-boundary','keyboard-tabs','reduced-motion'],consoleErrors:errors},null,2));
  console.log('ALL CONTEST FRONTEND REFINEMENT CHECKS PASSED');app.quit();
 }catch(error){console.error(error);console.error(await js('document.body.innerText').catch(()=>''));app.exit(1)}
});
