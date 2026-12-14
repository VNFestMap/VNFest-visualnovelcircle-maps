// Live upstream/UI checks and explicitly labelled browser failure simulations.
const {app,BrowserWindow,session}=require('electron');
const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');
const base='http://127.0.0.1:18091',out=path.resolve('.local/contest-acceptance');
app.setPath('userData',path.resolve('.local/contest-catalog-browser'));
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
class Client{
 constructor(){this.jar=new Map();this.csrf=''}
 async api(p,body,method){return this.req('/api/contests/v1/'+p,body,method)}
 async req(p,body,method){const response=await fetch(base+p,{method:body===undefined?'GET':method||'POST',headers:{Origin:base,'Content-Type':'application/json',Cookie:[...this.jar].map(([k,v])=>k+'='+v).join('; '),'X-Contest-CSRF':this.csrf},body:body===undefined?undefined:JSON.stringify(body)});for(const cookie of response.headers.getSetCookie()){const first=cookie.split(';')[0],at=first.indexOf('=');this.jar.set(first.slice(0,at),first.slice(at+1))}const data=await response.json();if(!response.ok||data.success===false)throw Error(response.status+' '+data.message);return data.data??data}
 async boot(){this.csrf=(await this.api('bootstrap')).csrf;return this}
}
app.whenReady().then(async()=>{
 const win=new BrowserWindow({show:false,width:1440,height:1100,webPreferences:{sandbox:true,contextIsolation:true,offscreen:true,backgroundThrottling:false}});
 const js=source=>win.webContents.executeJavaScript(source,true),errors=[],imageErrors=[];
 win.webContents.on('console-message',(_event,level,message)=>{if(level===3&&!message.startsWith('Failed to load resource:'))errors.push(message)});
 session.defaultSession.webRequest.onCompleted({urls:[base+'/*']},details=>{if(details.resourceType==='image'&&details.statusCode>=400)imageErrors.push({url:new URL(details.url).pathname,status:details.statusCode})});
 async function until(source){for(let i=0;i<250;i++){if(await js(source))return;await wait(100)}throw Error('Timed out: '+source+'\n'+await js('document.body.innerText'))}
 async function view(url,selector='.participation-page'){await win.loadURL(base+url);await until(`!!document.querySelector(${JSON.stringify(selector)})`);await wait(250)}
 async function search(term){await js(`(()=>{const input=document.querySelector('.catalog-browser input');input.value=${JSON.stringify(term)};input.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('.catalog-browser form').requestSubmit()})()`)}
 async function screenshot(name){await wait(250);fs.writeFileSync(path.join(out,name),(await win.webContents.capturePage()).toPNG())}
 async function accelerate(manager,event,open=true){event=await manager.api(`events/${event.id}/manage`);event=await manager.api(`events/${event.id}/deadline`,{version:event.version,reason:'本地知识库界面验收',deadline:Math.floor(Date.now()/1000)+2});await wait(2300);event=await manager.api(`events/${event.id}/confirm`,{version:event.version});if(open&&event.status!=='completed')event=await manager.api(`events/${event.id}/open`,{version:event.version});return event}
 try{
  const manager=await new Client().boot();await manager.req('/api/auth.php?action=login_local',{username:'contest-preview',password:'preview-local-2026'});for(const [name,value]of manager.jar)await session.defaultSession.cookies.set({url:base,name,value});
  const live=[],events=[];
  for(const [type,keyword,count]of [['moe','白羽',4],['twelve','WHITE ALBUM 2',12]]){
   let event=await manager.api('events',{title:type==='moe'?'知识库图片验收：萌战':'知识库图片验收：十二器',description:'真实知识库接口验收，本地合成活动',club_id:1,country:'china',type,rules:{mode:type==='twelve'?'score':'votes',identity:'anonymous',count,max_select:3,nomination_limit:5,visibility:'round_end',members_only:false},round_seconds:60,deadline:Math.floor(Date.now()/1000)+3600});event=await manager.api(`events/${event.id}/publish`,{version:event.version});
   await view('/contests/'+event.slug+'/');
   await search(keyword);await until("document.querySelectorAll('.catalog-source .catalog-card').length>1&&!document.querySelector('.catalog-source[aria-busy=true]')");
   assert.equal(await js("document.querySelectorAll('.catalog-source-error').length"),0,'live source failed');
   assert(await js("!!document.querySelector('.catalog-card-copy small')"),'search metadata missing');
   assert.equal(await js("[...document.querySelectorAll('.catalog-card-actions button')].filter(b=>b.textContent.trim()==='提名').every(b=>b.disabled)"),true,'guest can nominate without participation');
   for(const width of [390,768,1440]){win.setContentSize(width,1100);await wait(200);assert.equal(await js('document.documentElement.scrollWidth>innerWidth+1'),false,'search overflow '+width);await screenshot(`catalog-${type}-${width}.png`)}
   await js("[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='确认参与').click()");await until("document.querySelector('.snackbar')?.innerText.includes('可以参与')");
   for(const provider of ['Bangumi','VNDB']){
    await js(`(()=>{const source=document.querySelector('[aria-label="${provider}搜索结果"]');[...source.querySelectorAll('button')].find(b=>b.textContent.trim()==='查看详情').click()})()`);
    await until("!!document.querySelector('.catalog-detail[open]')&&!document.querySelector('.catalog-detail').innerText.includes('正在读取详情')");assert.equal(await js("!!document.querySelector('.catalog-detail .catalog-error')"),false,'live detail failed');
    await until("document.querySelector('.catalog-detail .entry-media').classList.contains('media-loaded')");
    await js("document.querySelector('.catalog-detail .media-open').focus();document.querySelector('.catalog-detail .media-open').click()");await until("!!document.querySelector('.image-preview[open]>img')&&document.querySelector('.image-preview>img').naturalWidth>0");
    await js("window.__dialogEvents=[];for(const name of ['cancel','close'])document.addEventListener(name,e=>window.__dialogEvents.push({name,target:e.target.className,bubbles:e.bubbles}),true)");
    win.webContents.sendInputEvent({type:'keyDown',keyCode:'Escape'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Escape'});await until("!document.querySelector('.image-preview[open]')");assert(await js("document.activeElement.classList.contains('media-open')"),'image preview focus not restored '+await js("JSON.stringify({active:document.activeElement.outerHTML.slice(0,180),dialogs:[...document.querySelectorAll('dialog')].map(d=>({name:d.className,open:d.open})),events:window.__dialogEvents})"));
    await screenshot(`catalog-detail-${type}-${provider}.png`);
    await js("[...document.querySelectorAll('.catalog-detail button')].find(b=>b.textContent.trim()==='确认提名').click()");await until("document.querySelector('.catalog-detail .actionbar').innerText.includes('已收录')");
    await js("document.querySelector('[aria-label=\"关闭条目详情\"]').click()");
    live.push({type,provider,search:true,detail:true,imageDecoded:true,nomination:true});
   }
   event=await manager.api(`events/${event.id}/manage`);assert.equal(event.entries.length,2);assert(event.entries.every(x=>x.image&&x.image_small&&x.image_large),'nomination lost canonical images');
   const source=await manager.api('catalog/search?'+new URLSearchParams({provider:'bangumi',type:type==='moe'?'character':'work',keyword}));
   if(source.pagination.bangumi.has_more){const before=await js("document.querySelector('[aria-label=\"Bangumi搜索结果\"]').querySelectorAll('.catalog-card').length");await js("[...document.querySelector('[aria-label=\"Bangumi搜索结果\"]').querySelectorAll('button')].find(b=>b.textContent.trim()==='加载更多').click()");await until(`document.querySelector('[aria-label="Bangumi搜索结果"]').querySelectorAll('.catalog-card').length>${before}`)}
   events.push(event);console.log('PASS live search, detail, image preview and nominations',type);
  }
  // Controlled UI-only failure simulations; backend failures have separate Go tests.
  const fixture=await manager.api('catalog/search?type=character&keyword='+encodeURIComponent('白羽'));
  await js(`(()=>{
   const original=window.fetch.bind(window);window.__catalogOriginal=original;window.__catalogMode='partial';window.__catalogCalls=[];
   const fixtures=${JSON.stringify(fixture.items)};
   window.fetch=(input,options)=>{const url=new URL(typeof input==='string'?input:input.url,location.href);if(!url.pathname.endsWith('/catalog/search'))return original(input,options);
    const provider=url.searchParams.get('provider'),keyword=url.searchParams.get('keyword'),page=Number(url.searchParams.get('page'));window.__catalogCalls.push({provider,keyword,page});
    const mode=window.__catalogMode,failed=mode==='partial'&&provider==='vndb',item=JSON.parse(JSON.stringify(fixtures.find(x=>x.sources[0].provider.startsWith(provider))));
    if(mode==='race')item.title=keyword==='慢查询'?'旧响应条目':'新响应条目';
    if(mode==='image-failure'){item.image_small='/contest-assets/missing-test-image.jpg';item.image=item.image_small;item.image_large=item.image_small}
    const data={items:failed?[]:[item],sources:{[provider]:failed?'timeout':'ok'},pagination:{[provider]:{page,has_more:false}}};
    return new Promise(resolve=>setTimeout(()=>resolve(new Response(JSON.stringify({success:true,data}),{headers:{'Content-Type':'application/json'}})),mode==='race'&&keyword==='慢查询'?600:30));
   };
  })()`);
  await search('故障模拟');await until("!!document.querySelector('[aria-label=\"VNDB搜索结果\"] .catalog-source-error')&&!!document.querySelector('[aria-label=\"Bangumi搜索结果\"] .catalog-card')");
  await js("window.__catalogMode='ok';window.__catalogCalls=[];document.querySelector('[aria-label=\"VNDB搜索结果\"] .catalog-source-error button').click()");await until("!document.querySelector('.catalog-source-error')");assert.deepEqual(await js("window.__catalogCalls.map(x=>x.provider)"),['vndb'],'retry queried successful source');
  await js("window.__catalogMode='race'");await search('慢查询');await search('新查询');await wait(850);assert(await js("[...document.querySelectorAll('.catalog-card-copy>strong')].every(x=>x.textContent==='新响应条目')"),'stale response won race');
  await js("window.__catalogCalls=[];document.querySelectorAll('.source-filters button')[1].click()");assert.equal(await js("document.querySelectorAll('.catalog-source').length"),1);assert.equal(await js("window.__catalogCalls.length"),0,'filter repeated query');
  await js("window.__catalogMode='image-failure'");await search('失效图片');await until("!!document.querySelector('.catalog-card .media-failed')");assert(await js("document.querySelector('.catalog-card .media-placeholder')?.getAttribute('aria-label').includes('图片暂不可用')"));await screenshot('catalog-mocked-image-failure.png');
  await js("window.fetch=window.__catalogOriginal;void 0");console.log('PASS explicitly simulated partial failure, retry, stale response and image placeholder');
  // Existing core APIs advance only synthetic events. Previewing never touches ballots.
  for(let event of events){
   const count=event.rules.count;for(let i=event.entries.length;i<count;i++)event=await manager.api(`events/${event.id}/entries`,{version:event.version,entry:{title:event.type==='moe'&&i===2?'这是一段用于检查长角色名称换行与按钮对齐的本地验收名称':'图片流程验收补充 '+(i+1),sources:[]}});
   event=await accelerate(manager,event);await view('/contests/'+event.slug+'/');await until("!!document.querySelector('.ballot-list .media-open')");
   await js("document.querySelector('.ballot-copy button').click()");const before=await js("document.querySelectorAll('.ballot-item.selected').length");await js("document.querySelector('.ballot-list .media-open').click()");await until("!!document.querySelector('.image-preview[open]')");await js("document.querySelector('[aria-label=\"关闭图片预览\"]').click()");assert.equal(await js("document.querySelectorAll('.ballot-item.selected').length"),before);
   await js("[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='确认提交').click()");await until("document.querySelector('.snackbar')?.innerText.includes('提交已确认')");
   event=await accelerate(manager,event,false);
   if(event.type==='moe'){const stage=event.stages.find(s=>s.id===event.current),all=stage.units.flatMap(u=>u.entries),first=event.entries.find(e=>e.sources.length).id,second=event.entries.find(e=>!e.sources.length).id;event=await manager.api(`events/${event.id}/reorder`,{version:event.version,reason:'验收有图与缺图、长短文案的按钮对齐',ids:[first,second,...all.filter(id=>id!==first&&id!==second)]})}
   event=await manager.api(`events/${event.id}/open`,{version:event.version});await view('/contests/'+event.slug+'/');await until("!!document.querySelector('.ballot-list .media-open')");
   if(event.type==='moe'){for(const width of [390,768,1440]){win.setContentSize(width,1100);await wait(250);const boxes=await js("[...document.querySelectorAll('.duel .ballot-actions>.m3-button')].map(b=>b.getBoundingClientRect().toJSON())");assert(boxes.length>=2&&boxes.length%2===0);for(let i=0;i<boxes.length;i+=2){assert(Math.abs(boxes[i].top-boxes[i+1].top)<=1,'duel action tops differ at '+width);assert(Math.abs(boxes[i].bottom-boxes[i+1].bottom)<=1,'duel action bottoms differ at '+width)}assert.equal(await js('document.documentElement.scrollWidth>innerWidth+1'),false);await screenshot('catalog-alignment-'+width+'.png')}}
   await screenshot('catalog-formal-'+event.type+'-1440.png');
   await js("document.querySelector('#phase-qualify').click()");await until("!!document.querySelector('.unit-panel .row .entry-media')");assert.equal(await js("!!document.querySelector('.sticky button')"),false);await js("document.querySelector('.unit-panel .media-open').click()");await until("!!document.querySelector('.image-preview[open]')");await js("document.querySelector('[aria-label=\"关闭图片预览\"]').click()");
   const viewer=await new Client().boot();for(const cookie of await session.defaultSession.cookies.get({url:base+'/api/contests/v1/'}))viewer.jar.set(cookie.name,cookie.value);await viewer.boot();
   const second=await new Client().boot();await second.api(`events/${event.id}/participation`,{});
   for(let round=0;round<5&&event.status!=='completed';round++){
    const stage=event.stages.find(s=>s.id===event.current);
    for(const unit of stage.units){if(unit.entries.length===1)continue;
     const values=unit.score_mode?Object.fromEntries(unit.entries.map((id,i)=>[id,unit.full_rank?Math.ceil((20-i)/2):10-i])):{[unit.entries[0]]:1};
     let current=await viewer.api(`events/${event.id}`);await viewer.api(`events/${event.id}/ballot`,{version:current.version,stage_id:stage.id,unit_id:unit.id,key:crypto.randomUUID(),values},'PUT');
     if(unit.score_mode&&unit.full_rank){current=await second.api(`events/${event.id}`);await second.api(`events/${event.id}/ballot`,{version:current.version,stage_id:stage.id,unit_id:unit.id,key:crypto.randomUUID(),values:Object.fromEntries(unit.entries.map((id,i)=>[id,Math.floor((20-i)/2)]))},'PUT')}
    }
    event=await accelerate(manager,event);
   }
   assert.equal(event.status,'completed');await view('/contests/'+event.slug+'/');await until("!!document.querySelector('.result-row .media-open')");await js("document.querySelector('.result-row .media-open').click()");await until("!!document.querySelector('.image-preview[open]>img')&&document.querySelector('.image-preview>img').naturalWidth>0");await js("document.querySelector('[aria-label=\"关闭图片预览\"]').click()");assert.equal(await js("!!document.querySelector('.sticky button')"),false);await screenshot('catalog-results-'+event.type+'.png');console.log('PASS actual images through final results',event.type);
  }
  const draft=await manager.api('events',{title:'管理端知识库补充验收',club_id:1,country:'china',type:'moe',rules:{mode:'votes',identity:'anonymous',count:4,max_select:3,nomination_limit:5,visibility:'round_end',members_only:false},round_seconds:60,deadline:Math.floor(Date.now()/1000)+3600});
  await view('/admin/contests/moe.html?club_id=1&country=china&event='+draft.id,'.editor');await js("document.querySelector('#manage-entries').click()");await js("[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='搜索并补充').click()");await until("!!document.querySelector('dialog[open] .catalog-browser')");await search('白羽');await until("!!document.querySelector('.catalog-card')&&!document.querySelector('.catalog-source[aria-busy=true]')");await js("[...document.querySelectorAll('.catalog-card button')].find(b=>b.textContent.trim()==='查看详情').click()");await until("!!document.querySelector('.catalog-detail[open]')&&!document.querySelector('.catalog-detail').innerText.includes('正在读取详情')");await until("document.querySelector('.catalog-detail .entry-media').classList.contains('media-loaded')");await js("document.querySelector('.catalog-detail .media-open').click()");await until("!!document.querySelector('.image-preview[open]')");win.webContents.sendInputEvent({type:'keyDown',keyCode:'Escape'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Escape'});await until("!document.querySelector('.image-preview[open]')");assert(await js("!!document.querySelector('.catalog-detail[open]')"),'image close dismissed management search');await js("[...document.querySelectorAll('.catalog-detail button')].find(b=>b.textContent.trim()==='补充条目').click()");await until("document.querySelector('.catalog-detail .actionbar').innerText.includes('已收录')");const savedDraft=await manager.api(`events/${draft.id}/manage`);assert(savedDraft.entries[0].image_large,'management supplement lost image');await screenshot('catalog-management-detail.png');console.log('PASS shared management search and nested image preview');
  assert.equal(errors.length,0,errors.join('\n'));
  fs.writeFileSync(path.join(out,'catalog-result.json'),JSON.stringify({status:'passed',live,simulated:['partial-source-failure','retry-only-failed-source','stale-response','image-failure'],checks:['source-filter','pagination','guest-search','nomination-image-persistence','image-focus-restoration','preview-keeps-vote','historical-images-read-only','final-result-images','management-supplement','duel-button-alignment'],widths:[390,768,1440],expectedImageFailures:imageErrors,consoleErrors:errors,events:events.map(e=>({id:e.id,type:e.type}))},null,2));
  console.log('ALL CATALOG LIVE AND SIMULATED UI CHECKS PASSED');app.quit();
 }catch(error){console.error(error);console.error(await js('document.body.innerText').catch(()=>''));app.exit(1)}
});
