const {app,BrowserWindow,session}=require('electron'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const base='http://127.0.0.1:18091',route='/contests/be64ed43f1f56273584e75e99fc5f647/',out=path.resolve('.local/contest-acceptance');
app.setPath('userData',path.resolve('.local/contest-matches-browser'));const wait=ms=>new Promise(r=>setTimeout(r,ms));
app.whenReady().then(async()=>{
 await session.defaultSession.clearStorageData({storages:['cookies']});
 const w=new BrowserWindow({show:false,width:1440,height:1000,webPreferences:{sandbox:true,offscreen:true,backgroundThrottling:false}}),js=s=>w.webContents.executeJavaScript(s,true),rows=[];
 async function until(s){for(let i=0;i<100;i++){if(await js(s))return;await wait(100)}throw Error(s)}
 try{
  await w.loadURL(base+route);await until("document.querySelectorAll('.match-ballot').length===2");
  if(await js("!!document.querySelector('.participation-entry')")){await js("document.querySelector('.participation-entry button').click()");await until("!document.querySelector('.participation-entry')")}
  await js("document.querySelectorAll('.match-ballot')[0].querySelector('.ballot-actions button').click();document.querySelectorAll('.match-ballot')[1].querySelectorAll('.ballot-actions button')[1].click()");await wait(300);
  assert.deepEqual(await js("[...document.querySelectorAll('.match-ballot')].map(m=>m.querySelectorAll('.selected').length)"),[1,1]);
  for(const width of [1440,768,390]){w.setContentSize(width,1000);await wait(350);const m=await js("({width:innerWidth,overflow:document.documentElement.scrollWidth>innerWidth+1,borders:[...document.querySelectorAll('.ballot-item.selected')].map(e=>({width:getComputedStyle(e).borderTopWidth,shadow:getComputedStyle(e).boxShadow})),bottoms:[...document.querySelectorAll('.match-ballot')].map(m=>[...m.querySelectorAll('.ballot-actions')].map(e=>e.getBoundingClientRect().bottom))})");assert(!m.overflow);assert(m.borders.every(b=>b.width==='1px'&&b.shadow==='none'));assert(m.bottoms.every(b=>Math.abs(b[0]-b[1])<=1));rows.push(m);fs.writeFileSync(path.join(out,'matches-'+width+'.png'),(await w.webContents.capturePage()).toPNG())}
  await js("document.querySelectorAll('.match-submit button')[0].click()");await until("document.querySelectorAll('.match-heading')[0].innerText.includes('已提交')");assert.equal(await js("document.querySelectorAll('.match-ballot')[1].querySelectorAll('.selected').length"),1);
  await until("!document.querySelector('.match-submit button').disabled");await js("document.querySelectorAll('.match-submit button')[1].click()");await until("[...document.querySelectorAll('.match-heading')].every(e=>e.innerText.includes('已提交'))");
  await w.loadURL(base+route);await until("document.querySelectorAll('.match-ballot').length===2");assert.deepEqual(await js("[...document.querySelectorAll('.match-ballot')].map(m=>m.querySelectorAll('.selected').length)"),[1,1]);
  await js("document.querySelectorAll('.match-ballot')[0].querySelectorAll('.ballot-actions button')[1].click()");await js("document.querySelectorAll('.match-submit button')[0].click()");await until("document.querySelector('.snackbar')?.innerText.includes('提交已确认')");
  const all=(await(await fetch(base+'/api/contests/v1/events')).json()).data;const old=all.find(e=>e.type==='moe'&&e.status==='completed');assert(old);await w.loadURL(base+'/contests/'+old.slug+'/?view=voting');await until("!!document.querySelector('.match-ballot')");assert.equal(await js("document.querySelectorAll('.match-submit button,.match-ballot .ballot-actions button').length"),0);
  fs.writeFileSync(path.join(out,'matches-result.json'),JSON.stringify({status:'passed',checks:['all-round-matches-visible','one-selection-per-match','drafts-independent','two-real-submits','reload-both-ballots','replace-one-ballot','history-read-only','uniform-single-border','responsive-alignment'],rows},null,2));console.log('PASS all matches, independent real ballots, border and history');app.quit();
 }catch(e){console.error(e);console.error(await js('document.body.innerText').catch(()=>''));app.exit(1)}
});
