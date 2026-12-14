// Real local API fixtures; visual/interaction checks never target production.
const {app,BrowserWindow,session}=require('electron');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const base='http://127.0.0.1:18091',out=path.resolve('.local/contest-acceptance');
app.setPath('userData',path.resolve('.local/contest-twelve-design-browser'));
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
class Client{
 constructor(){this.cookies=new Map()}
 async request(p,body,method='POST'){
  const r=await fetch(base+p,{method:body===undefined?'GET':method,headers:{Origin:base,'Content-Type':'application/json',Cookie:[...this.cookies].map(([k,v])=>k+'='+v).join('; '),'X-Contest-CSRF':this.csrf||''},body:body===undefined?undefined:JSON.stringify(body)});
  for(const c of r.headers.getSetCookie()){const [k,v]=c.split(';')[0].split('=');this.cookies.set(k,v)}
  const d=await r.json();assert(r.ok&&d.success!==false,JSON.stringify(d));return d.data??d;
 }
 async boot(){this.csrf=(await this.request('/api/contests/v1/bootstrap')).csrf;return this}
 api(p,b,m){return this.request('/api/contests/v1/'+p,b,m)}
}
app.whenReady().then(async()=>{
 fs.mkdirSync(out,{recursive:true});
 const win=new BrowserWindow({show:false,width:1440,height:1040,webPreferences:{sandbox:true,offscreen:true,backgroundThrottling:false}});
 const errors=[],checks=[],measurements=[],expectedFailures=[];
 win.webContents.on('console-message',(_event,level,message)=>{if(level===3)errors.push(message)});
 const js=s=>win.webContents.executeJavaScript(s,true);
 const check=(name,value)=>{assert(value,name);checks.push(name)};
 async function until(s){for(let i=0;i<200;i++){if(await js(s))return;await wait(100)}throw Error('Timed out '+s)}
 async function view(url,selector='.twelve-participation'){await win.loadURL(base+url);await until(`!!document.querySelector(${JSON.stringify(selector)})`);await wait(450)}
 async function shot(name){await wait(450);fs.writeFileSync(path.join(out,name+'.png'),(await win.webContents.capturePage()).toPNG())}
 async function phase(name){await js(`document.querySelector('#phase-${name}').click()`);await wait(400)}
 try{
  const manager=await new Client().boot();await manager.request('/api/auth.php?action=login_local',{username:'contest-preview',password:'preview-local-2026'});await manager.boot();
  const rule={mode:'score',identity:'anonymous',count:12,max_select:3,nomination_limit:5,visibility:'round_end',members_only:false};
  let event=await manager.api('events',{club_id:1,country:'china',type:'twelve',title:'十二器界面验收活动',description:'提名、海选与分组评分。最终公布十二部作品的排名。',rules:rule,round_seconds:86400,deadline:Math.floor(Date.now()/1000)+86400});
  // Reuse verified source identities, never unverified client image URLs.
  const list=await manager.api('events');let sources=[];
  for(const e of list.filter(e=>e.title==='知识库图片验收：十二器')){const detail=await manager.api('events/'+e.id);sources=detail.entries.filter(x=>x.sources?.length).slice(0,2);if(sources.length)break}
  for(let i=0;i<12;i++){
   const entry=sources[i]?{title:sources[i].title,sources:sources[i].sources}:{title:i===2?'界面验收作品：用于检查多行作品名称和评分控件的对齐情况':'界面验收作品 '+(i+1),sources:[]};
   event=await manager.api('events/'+event.id+'/entries',{version:event.version,entry});
  }
  event=await manager.api('events/'+event.id+'/publish',{version:event.version});
  const route='/contests/'+event.slug+'/';await view(route);await shot('twelve-design-nomination-1440');
  check('desktop chapter and content',await js("(()=>{const a=document.querySelector('.twelve-chapter').getBoundingClientRect(),b=document.querySelector('.participation-content').getBoundingClientRect();return a.width>=300&&a.width<=340&&b.left>a.right})()"));
  await phase('voting');check('future phase read only',await js("document.querySelector('#phase-panel').innerText.includes('尚未开始')&&!document.querySelector('.sticky')"));await phase('nomination');
  await js("[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='确认参与').click()");await until("document.querySelector('.snackbar')?.innerText.includes('可以参与')");
  await js("(()=>{const x=document.querySelector('.catalog-browser input');x.value='WHITE ALBUM 2';x.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('.catalog-browser form').requestSubmit()})()");
  await until("document.querySelectorAll('.catalog-card').length>0&&!document.querySelector('.catalog-source[aria-busy=true]')");await shot('twelve-design-search-1440');
  await js("[...document.querySelectorAll('.catalog-card button')].find(b=>b.textContent.trim()==='查看详情').click()");await until("!!document.querySelector('.catalog-detail[open]')&&!document.querySelector('.catalog-detail').innerText.includes('正在读取详情')");
  await shot('twelve-design-detail-1440');await js("document.querySelector('.catalog-detail .dialog-head button').click()");
  await phase('overview');await shot('twelve-design-overview-1440');
  async function closeStage(){event=await manager.api('events/'+event.id+'/manage');event=await manager.api('events/'+event.id+'/deadline',{version:event.version,deadline:Math.floor(Date.now()/1000)+2,reason:'本地界面验收截止'});await wait(2300);event=await manager.api('events/'+event.id+'/confirm',{version:event.version});event=await manager.api('events/'+event.id+'/open',{version:event.version})}
  await closeStage();await view(route);check('qualify current default',await js("document.querySelector('#phase-qualify').getAttribute('aria-selected')==='true'"));
  await js("document.querySelector('.ballot-actions button').click()");await phase('overview');await phase('qualify');check('qualify draft retained',await js("document.querySelectorAll('.ballot-item.selected').length===1"));
  await js("document.querySelector('.sticky button').click()");await until("document.querySelector('.snackbar')?.innerText.includes('提交已确认')");await shot('twelve-design-qualify-1440');
  await closeStage();await view(route);check('four voting groups',await js("document.querySelectorAll('.unit-tabs [role=tab]').length===4"));
  await js("(()=>{for(const x of document.querySelectorAll('.score-label select')){x.value='8';x.dispatchEvent(new Event('change',{bubbles:true}))}})()");
  await js("document.querySelectorAll('.unit-tabs button')[1].click()");await wait(400);await js("document.querySelectorAll('.unit-tabs button')[0].click()");await wait(400);
  check('score drafts retained',await js("[...document.querySelectorAll('.score-label select')].every(s=>s.value==='8')"));
  if(await js("!!document.querySelector('.ballot-item .media-open')")){
   const old=await js("[...document.querySelectorAll('.score-label select')].map(s=>s.value).join(',')");await js("document.querySelector('.ballot-item .media-open').focus();document.querySelector('.ballot-item .media-open').click()");await until("!!document.querySelector('.image-preview[open]')");await shot('twelve-design-image-1440');await js("document.querySelector('.image-preview .dialog-head button').click()");await until("document.activeElement.classList.contains('media-open')");check('image preview preserves scores',old===await js("[...document.querySelectorAll('.score-label select')].map(s=>s.value).join(',')"));check('image preview restores focus',true);
  }
  await js("document.querySelector('.sticky button').click()");await until("document.querySelector('.snackbar')?.innerText.includes('提交已确认')");check('real score submit',await js("document.querySelector('.sticky').innerText.includes('已提交')"));
  for(const [width,height]of [[1440,1040],[1080,1000],[768,1000],[390,1000],[390,460]]){
   win.setContentSize(width,height);await wait(450);await js('window.scrollTo(0,0)');
   const m=await js("(()=>{const c=document.querySelector('.twelve-chapter').getBoundingClientRect(),p=document.querySelector('.participation-content').getBoundingClientRect();return {width:innerWidth,overflow:document.documentElement.scrollWidth>innerWidth+1,chapterTop:c.top,contentTop:p.top,chapterHeight:c.height,display:getComputedStyle(document.querySelector('.chapter-art')).display,actionX:[...document.querySelectorAll('.ballot-actions')].map(e=>e.getBoundingClientRect().right)}})()");
   check('no overflow '+width+'x'+height,!m.overflow);check('action columns align '+width+'x'+height,Math.max(...m.actionX)-Math.min(...m.actionX)<=1);if(width<=1080)check('compact mobile chapter '+width+'x'+height,m.chapterHeight<250&&m.display==='none');measurements.push(m);await shot('twelve-design-voting-'+width+'x'+height);
  }
  win.setContentSize(390,1000);await wait(200);await phase('voting');await js('window.scrollTo(0,0)');const top=await js("document.querySelector('.participation-content').getBoundingClientRect().top");
  for(let i=0;i<20;i++){await js("document.querySelector('#phase-overview').click();document.querySelector('#phase-voting').click();document.querySelectorAll('.unit-tabs button')[1].click();document.querySelectorAll('.unit-tabs button')[0].click()");await wait(30)}
  await wait(500);await js('window.scrollTo(0,0)');check('20 rapid cycles stable layout',Math.abs(top-await js("document.querySelector('.participation-content').getBoundingClientRect().top"))<=1);check('one active phase panel',await js("document.querySelectorAll('#phase-panel>.panel-enter').length===1"));check('no animation residue',await js("[...document.querySelectorAll('.panel-enter')].every(e=>!e.style.transform&&!e.style.opacity)"));
  const url=await js('location.href');await win.reload();await until("!!document.querySelector('.unit-tabs')");check('deep link reload',url===await js('location.href'));
  await phase('overview');await phase('voting');await js('history.back()');await until("document.querySelector('#phase-overview').getAttribute('aria-selected')==='true'");await js('history.forward()');await until("document.querySelector('#phase-voting').getAttribute('aria-selected')==='true'");check('back and forward',true);
  await phase('nomination');check('historical nomination read only',await js("!document.querySelector('.catalog-browser')&&document.querySelector('#phase-panel').innerText.includes('仅供查看')"));await phase('voting');
  win.webContents.debugger.attach('1.3');await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled',{enabled:true});await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});await phase('overview');check('reduced motion',await js("document.querySelector('.panel-enter').style.transform===''&&getComputedStyle(document.querySelector('.panel-enter')).animationName==='none'"));await js("document.querySelector('#phase-overview').focus()");win.webContents.sendInputEvent({type:'keyDown',keyCode:'Right'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Right'});await until("document.querySelector('#phase-nomination').getAttribute('aria-selected')==='true'");check('keyboard phase navigation',true);await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia',{features:[]});win.webContents.debugger.detach();
  await js("document.querySelector('[aria-label=\"切换明暗主题\"]').click()");await wait(200);win.setContentSize(1440,1040);await phase('voting');check('dark semantic palette',await js("getComputedStyle(document.documentElement).getPropertyValue('--surface').trim()==='#11151c'"));await shot('twelve-design-dark-1440');
  await js("for(let i=0;i<20;i++){document.querySelector('#phase-overview').click();document.querySelector('#phase-voting').click()}document.querySelector('#phase-results').click()");await wait(600);check('desktop interrupted transition latest wins',await js("document.querySelector('#phase-results').getAttribute('aria-selected')==='true'&&!document.documentElement.dataset.twelveTransition&&document.querySelector('#phase-panel').innerText.includes('尚未公布')"));await phase('voting');
  const fallbackWin=new BrowserWindow({show:false,width:390,height:800,webPreferences:{sandbox:true,offscreen:true,backgroundThrottling:false,partition:'twelve-motion-failure-'+Date.now()}});let blockedMotionRequests=0;
  fallbackWin.webContents.session.webRequest.onBeforeRequest({urls:['*://*/*']},(details,callback)=>{if(new URL(details.url).pathname==='/js/lib/gsap-3.13.0.min.js'){blockedMotionRequests++;callback({cancel:true})}else callback({})});
  try{
   await fallbackWin.loadURL(base+route);for(let i=0;i<100;i++){if(await fallbackWin.webContents.executeJavaScript("!!document.querySelector('#phase-overview')"))break;await wait(100)}
   await fallbackWin.webContents.executeJavaScript("document.startViewTransition=undefined;document.querySelector('#phase-overview').click()",true);await wait(500);
   const state=await fallbackWin.webContents.executeJavaScript("({gsap:!!window.gsap,opacity:getComputedStyle(document.querySelector('.panel-enter')).opacity,text:document.querySelector('#phase-panel').innerText.includes('活动概览')})");
   check('motion resource failure keeps content usable',blockedMotionRequests>0&&!state.gsap&&state.opacity==='1'&&state.text);expectedFailures.push({scenario:'GSAP blocked in isolated browser',requests:blockedMotionRequests});
  }finally{fallbackWin.destroy()}
  event=await manager.api('events/'+event.id+'/manage');event=await manager.api('events/'+event.id+'/pause',{version:event.version,reason:'本地暂停验收'});await view(route);check('paused read only',await js("!document.querySelector('.sticky')&&document.querySelector('#phase-panel').innerText.includes('已暂停')"));event=await manager.api('events/'+event.id+'/resume',{version:event.version,reason:'继续本地验收'});
  // Separate authenticated browser checks for workspace and iframe styles.
  for(const [name,value]of manager.cookies)await session.defaultSession.cookies.set({url:base,name,value});
  await view('/admin/contests/twelve.html?club_id=1&country=china&event='+event.id,'.editor');await shot('twelve-design-workspace-1440');check('workspace chapter styling',await js("!!document.querySelector('.twelve-app .manager-chibi')"));
  for(const id of ['rules','entries','round','publish']){await js(`document.querySelector('#manage-${id}').click()`);await wait(350)}
  win.setContentSize(390,1000);await wait(350);check('workspace mobile no overflow',await js('document.documentElement.scrollWidth<=innerWidth+1'));await shot('twelve-design-workspace-390');
  win.setContentSize(1440,1040);await view('/admin/contests/?club_id=1&country=china&event='+event.id+'&theme=light','.editor');
  // Real parent manager selects a club before rendering its same-origin iframe.
  await view('/admin/club_manager.html?tab=vote_projects','.ant-select');await js("document.querySelector('.ant-select-selector').dispatchEvent(new MouseEvent('mousedown',{bubbles:true}))");await until("!![...document.querySelectorAll('.ant-select-item-option')].find(e=>e.innerText.match(/本地预览同好会|VNFest 同好会/))");await js("[...document.querySelectorAll('.ant-select-item-option')].find(e=>e.innerText.match(/本地预览同好会|VNFest 同好会/)).click()");await until("!!document.querySelector('iframe')?.contentDocument.querySelector('.editor')");
  await js(`(()=>{const d=document.querySelector('iframe').contentDocument;d.querySelector('[data-event-id="${event.id}"]').click()})()`);await until(`document.querySelector('iframe').contentDocument.querySelector('.event-item.active')?.dataset.eventId===${JSON.stringify(event.id)}&&!!document.querySelector('iframe').contentDocument.querySelector('.twelve-app')`);
  for(const theme of ['light','dark']){if(await js(`document.documentElement.dataset.theme!==${JSON.stringify(theme)}`))await js("document.querySelector('[aria-label=\"切换主题\"]').click()");await until(`document.querySelector('iframe').contentDocument.documentElement.dataset.theme===${JSON.stringify(theme)}`);check('embedded '+theme+' parent palette',await js("(()=>{const f=document.querySelector('iframe');return f.contentWindow.getComputedStyle(f.contentDocument.documentElement).getPropertyValue('--primary').trim()===getComputedStyle(document.documentElement).getPropertyValue('--vn-primary').trim()})()"));await shot('twelve-design-embedded-'+theme)}
  await js("(()=>{const d=document.querySelector('iframe').contentDocument;[...d.querySelectorAll('button')].find(b=>b.textContent.trim()==='创建').click()})()");await wait(300);
  check('creation compatible fields retained',await js("(()=>{const d=document.querySelector('iframe').contentDocument;const name=d.querySelector('.fields input');name.value='保留填写内容';name.dispatchEvent(new Event('input',{bubbles:true}));let type=d.querySelector('.fields select');type.value='twelve';type.dispatchEvent(new Event('change',{bubbles:true}));d.querySelector('#manage-rules').click();return true})()"));await wait(300);
  await js("(()=>{const d=document.querySelector('iframe').contentDocument,x=d.querySelector('.fields select');x.value='code';x.dispatchEvent(new Event('change',{bubbles:true}));d.querySelector('#manage-basic').click()})()");await wait(300);
  await js("(()=>{const d=document.querySelector('iframe').contentDocument,x=d.querySelector('.fields select');x.value='moe';x.dispatchEvent(new Event('change',{bubbles:true}))})()");await wait(300);
  check('title retained through type change',await js("document.querySelector('iframe').contentDocument.querySelector('.fields input').value==='保留填写内容'"));await js("document.querySelector('iframe').contentDocument.querySelector('#manage-rules').click()");await wait(300);check('identity retained through type change',await js("document.querySelector('iframe').contentDocument.querySelector('.fields select').value==='code'"));
  check('no browser console errors',errors.length===0);
  fs.writeFileSync(path.join(out,'twelve-design-result.json'),JSON.stringify({status:'passed',fixture:event.slug,checks,measurements,expectedMotionFailures:expectedFailures,consoleErrors:errors},null,2));console.log('PASS twelve design '+checks.length+' checks; fixture '+event.slug);app.quit();
 }catch(error){console.error(error);console.error(await js('document.body.innerText').catch(()=>''));app.exit(1)}
});
