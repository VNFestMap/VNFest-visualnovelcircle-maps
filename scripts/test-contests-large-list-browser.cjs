// Controlled browser fixtures measure rendering independently of real API/domain
// compatibility tests. No production API and no upstream knowledge-base traffic.
const {app,BrowserWindow,session}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const base='http://127.0.0.1:18091',out=path.resolve('.local/contest-acceptance');app.setPath('userData',path.resolve('.local/contest-large-browser'));
const wait=ms=>new Promise(r=>setTimeout(r,ms));
function fixture(type,n,phase,count=48){
 const entries=Array.from({length:n},(_,i)=>({id:'entry-'+i,title:(type==='moe'?'角色':'作品')+' '+String(i+1).padStart(4,'0'),original:'',work:'',image:'/contest-assets/chibi/chibi-12.webp?scale='+i,sources:[],status:i%13===0&&phase==='manager'?'excluded':'active'}));
 const rules={identity:'anonymous',count,max_select:3,nomination_limit:5,visibility:'round_end',mode:'votes'},st={id:'large-stage',kind:phase==='nomination'?'nomination':'qualify',status:'open',deadline:Math.floor(Date.now()/1000)+86400,rules,round:1,units:[]};
 if(phase==='voting'&&type==='moe'){st.kind='moe';let size=1;while(size<count)size*=2;const ids=entries.slice(0,count).map(e=>e.id);for(let i=0;i<size/2;i++)st.units.push({id:'match-'+i,name:'第 '+(i+1)+' 场',entries:[ids[i],ids[size-1-i]].filter(Boolean),take:1})}
 else if(phase!=='nomination')st.units=[{id:'large-unit',entries:entries.map(e=>e.id),take:count,score_mode:false}];
 return {id:'be64ed43f1f56273584e75e99fc5f647',slug:'be64ed43f1f56273584e75e99fc5f647',title:type==='moe'?'萌战角色评选':'十二器作品评选',club_name:'VNFest 同好会',club_id:1,country:'china',type,status:'active',version:1,entries,stages:[st],current:st.id,rules,results:[],operations:[],participating:true,round_seconds:86400,nomination_deadline:st.deadline};
}
app.whenReady().then(async()=>{
 const w=new BrowserWindow({show:false,width:1440,height:1000,webPreferences:{sandbox:true,offscreen:true,backgroundThrottling:false}}),js=s=>w.webContents.executeJavaScript(s,true),results=[],errors=[];
 w.webContents.on('console-message',(_e,l,m)=>{if(l===3)errors.push(m)});w.webContents.debugger.attach('1.3');await w.loadURL(base+'/contests/');
 await w.webContents.debugger.sendCommand('Page.enable');await w.webContents.debugger.sendCommand('Performance.enable');await w.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled',{enabled:true});let injection;
 async function until(s){for(let i=0;i<150;i++){if(await js(s))return;await wait(50)}throw Error(s)}
 async function show(data,manager=false){
  if(injection)await w.webContents.debugger.sendCommand('Page.removeScriptToEvaluateOnNewDocument',{identifier:injection});
  const source=`(()=>{const fixture=${JSON.stringify(data)},original=window.fetch.bind(window);window.__longTasks=[];try{new PerformanceObserver(list=>window.__longTasks.push(...list.getEntries().map(e=>e.duration))).observe({type:'longtask',buffered:true})}catch{}window.fetch=(input,options)=>{const url=new URL(typeof input==='string'?input:input.url,location.href);if(url.pathname.startsWith('/api/contests/v1/events/'+fixture.id)&&(!options?.method||options.method==='GET'))return Promise.resolve(new Response(JSON.stringify({success:true,data:fixture}),{headers:{'Content-Type':'application/json'}}));return original(input,options)}})()`;
  injection=(await w.webContents.debugger.sendCommand('Page.addScriptToEvaluateOnNewDocument',{source})).identifier;
  await w.loadURL(base+(manager?'/admin/contests/'+data.type+'.html?club_id=1&country=china&event='+data.id:'/contests/'+data.slug+'/'));
  if(manager){await until("!!document.querySelector('#manage-entries')");await js("document.querySelector('#manage-entries').click()")}
  await until(data.stages[0].kind==='moe'?"!!document.querySelector('.match-ballot')":"!!document.querySelector('.entry-pager')");await wait(350);
 }
 async function clickText(text,scope='.entry-pagination'){await js(`(()=>{const scope=document.querySelector(${JSON.stringify(scope)});[...scope.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(text)}).click()})()`);await wait(40)}
 async function count(selector){return js(`document.querySelectorAll(${JSON.stringify(selector)}).length`)}
 try{
  const login=await fetch(base+'/api/auth.php?action=login_local',{method:'POST',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({username:'contest-preview',password:'preview-local-2026'})});assert(login.ok);for(const c of login.headers.getSetCookie()){const x=c.split(';')[0],i=x.indexOf('=');await session.defaultSession.cookies.set({url:base,name:x.slice(0,i),value:x.slice(i+1)})}
  if(!process.argv.includes('--matches-only'))for(const type of ['moe','twelve'])for(const n of [150,300,1000])for(const phase of ['nomination','qualify','manager']){
   const data=fixture(type,n,phase);await show(data,phase==='manager');const selector=phase==='nomination'?'.nomination-entry':phase==='manager'?'.entry-row':'.ballot-item';assert.equal(await count(selector),48);
   await js(`(()=>{const q=document.querySelector('.entry-pager input[type=search]');q.value=${JSON.stringify(data.entries.at(-1).title)};q.dispatchEvent(new Event('input',{bubbles:true}))})()`);await wait(70);assert.equal(await count(selector),1,'name filter');await js("(()=>{const q=document.querySelector('.entry-pager input[type=search]');q.value='';q.dispatchEvent(new Event('input',{bubbles:true}))})()");await wait(70);
   if(phase==='manager'){await js("(()=>{const s=document.querySelector('[aria-label=\"收录状态\"]');s.value='active';s.dispatchEvent(new Event('change',{bubbles:true}))})()");await wait(70);assert.equal(await count('.entry-row.excluded'),0);await js("(()=>{const s=document.querySelector('[aria-label=\"收录状态\"]');s.value='';s.dispatchEvent(new Event('change',{bubbles:true}))})()");await wait(70)}
   const timings=[];
   if(phase==='qualify'){
    const latency=await js("(async()=>{const start=performance.now();document.querySelector('.ballot-actions button').click();for(let i=0;i<10;i++){await new Promise(requestAnimationFrame);if(document.querySelector('.ballot-item.selected'))return performance.now()-start}return 999})()");assert(latency<100,'selection latency '+latency);timings.push(latency);
    await clickText('下一页');await js("document.querySelector('.ballot-actions button').click()");await clickText('上一页');assert.equal(await count('.ballot-item.selected'),1);
    await js("document.querySelector('.entry-pager .check input').click()");await wait(50);assert.equal(await count('.ballot-item.selected'),2);await js("document.querySelector('.entry-pager .check input').click()");await wait(50);
    await clickText('下一页');await js("document.querySelectorAll('.ballot-actions button')[1].click();document.querySelectorAll('.ballot-actions button')[2].click()");await wait(50);assert(await js("document.querySelector('.ballot-progress').innerText.includes('已选择 3')"));
   }
   if(phase==='manager'){await js("document.querySelector('.entry-row input').click()");await clickText('下一页');await js("document.querySelector('.entry-row input').click()");await clickText('上一页');assert(await js("document.querySelector('.entry-row input').checked"))}
   await w.webContents.debugger.sendCommand('HeapProfiler.collectGarbage');const before=await w.webContents.debugger.sendCommand('Memory.getDOMCounters');
   for(let cycle=0;cycle<30;cycle++){await clickText('下一页');assert(await count(selector)<=48);await clickText('上一页');assert(await count(selector)<=48)}
   await w.webContents.debugger.sendCommand('HeapProfiler.collectGarbage');const after=await w.webContents.debugger.sendCommand('Memory.getDOMCounters');assert(after.nodes-before.nodes<160,'DOM growth '+(after.nodes-before.nodes));assert(after.jsEventListeners-before.jsEventListeners<25,'listener growth');
   for(const width of [390,768,1080,1440]){w.setContentSize(width,1000);await wait(80);assert(await js('document.documentElement.scrollWidth<=innerWidth+1'),'overflow '+type+n+phase+width)}
   const longTasks=await js('window.__longTasks');results.push({type,n,phase,itemsMounted:await count(selector),selectionMs:timings,domBefore:before,domAfter:after,longTasksMs:longTasks});
   if(n===1000){fs.writeFileSync(path.join(out,'large-'+type+'-'+phase+'-1440.png'),(await w.webContents.capturePage()).toPNG())}
   console.log('PASS large list',type,n,phase);
  }
  for(const n of [48,128]){
   const data=fixture('moe',1000,'voting',n);await show(data).catch(async e=>{if(!await count('.match-ballot'))throw e});
   const expected=n===48?16:64;assert.equal(await count('.match-ballot'),expected);if(n===48){assert(await js("document.querySelector('.bye-list').innerText.includes('16')"));assert.equal(await js("document.querySelector('.bye-list').open"),false)}
   const label=await js("document.querySelector('.match-heading h3').innerText.replace(/\\s+/g,'')");await js(`(()=>{const q=document.querySelector('[aria-label="搜索场次或角色"]');q.value=${JSON.stringify(label)};q.dispatchEvent(new Event('input',{bubbles:true}))})()`);await wait(80);assert.equal(await count('.match-ballot'),1,'space-insensitive match search');await js("(()=>{const q=document.querySelector('[aria-label=\"搜索场次或角色\"]');q.value='';q.dispatchEvent(new Event('input',{bubbles:true}))})()");await wait(80);
   await js("document.querySelector('.match-ballot .ballot-actions button').click()");await js("(()=>{const s=document.querySelector('[aria-label=\"场次状态\"]');s.value='submitted';s.dispatchEvent(new Event('change',{bubbles:true}))})()");await wait(80);assert.equal(await count('.match-ballot'),0);await js("(()=>{const s=document.querySelector('[aria-label=\"场次状态\"]');s.value='all';s.dispatchEvent(new Event('change',{bubbles:true}))})()");await wait(80);assert.equal(await count('.ballot-item.selected'),1);results.push({type:'moe',formal:n,matches:expected,byeCount:n===48?16:0});
  }
  assert.equal(errors.length,0,errors.join('\n'));fs.writeFileSync(path.join(out,process.argv.includes('--matches-only')?'large-match-filter-result.json':'large-list-result.json'),JSON.stringify({status:'passed',fixtureType:'controlled browser responses; real database tests recorded separately',results,consoleErrors:errors},null,2));console.log('PASS all large-list browser checks');app.quit();
 }catch(e){console.error(e);console.error(await js('document.body.innerText.slice(0,2000)').catch(()=>''));app.exit(1)}
});
