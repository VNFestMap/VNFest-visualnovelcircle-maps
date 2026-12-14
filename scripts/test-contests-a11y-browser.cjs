// Isolated local UI checks. Never sends requests to production.
const {app,BrowserWindow,session}=require('electron');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const base='http://127.0.0.1:18091';
app.setPath('userData',path.resolve('.local/contest-a11y-browser'));
const wait=ms=>new Promise(r=>setTimeout(r,ms));
app.whenReady().then(async()=>{
 const win=new BrowserWindow({show:false,width:1440,height:1000,webPreferences:{sandbox:true,offscreen:true,backgroundThrottling:false}});
 const js=s=>win.webContents.executeJavaScript(s);
 async function until(s){for(let i=0;i<100;i++){if(await js(s))return;await wait(100)}throw Error('Timed out: '+s)}
 try{
  const login=await fetch(base+'/api/auth.php?action=login_local',{method:'POST',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({username:'contest-preview',password:'preview-local-2026'})});
  assert.equal(login.status,200);
  for(const cookie of login.headers.getSetCookie()){const first=cookie.split(';')[0],at=first.indexOf('=');await session.defaultSession.cookies.set({url:base,name:first.slice(0,at),value:first.slice(at+1)})}
  await win.loadURL(base+'/admin/contests/moe.html?club_id=1&country=china');
  await until("!!document.querySelector('.event-item')");
  if(await js("document.documentElement.style.colorScheme==='dark'"))await js("document.querySelector('[aria-label=\"切换明暗主题\"]').click()");
  const light=await js("getComputedStyle(document.documentElement).getPropertyValue('--surface')");
  await js("document.querySelector('[aria-label=\"切换明暗主题\"]').click()");
  assert.equal(await js("document.documentElement.style.colorScheme"),'dark');
  assert.notEqual(await js("getComputedStyle(document.documentElement).getPropertyValue('--surface')"),light);
  fs.writeFileSync(path.resolve('.local/contest-acceptance/theme-dark-1440.png'),(await win.webContents.capturePage()).toPNG());
  await js("document.querySelector('[aria-label=\"切换明暗主题\"]').click()");
  await js("document.querySelector('.event-item').click()");
  await until("!![...document.querySelectorAll('header button')].find(b=>b.textContent.trim()==='分享')");
  await js("(()=>{const b=[...document.querySelectorAll('header button')].find(b=>b.textContent.trim()==='分享');b.focus();b.click()})()");
  await until("!!document.querySelector('dialog[open] .qr')");
  assert(await js("document.querySelector('dialog').contains(document.activeElement)"),'dialog did not receive focus');
  win.webContents.sendInputEvent({type:'keyDown',keyCode:'Tab'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Tab'});await wait(100);
  assert(await js("document.querySelector('dialog').contains(document.activeElement)"),'tab escaped modal');
  win.webContents.sendInputEvent({type:'keyDown',keyCode:'Escape'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Escape'});
  await until("!document.querySelector('dialog[open]')");
  assert.equal(await js("document.activeElement.textContent.trim()"),'分享','dialog did not restore focus');
  win.webContents.debugger.attach('1.3');
  await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled',{enabled:true});
  await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  assert(await js("matchMedia('(prefers-reduced-motion: reduce)').matches"));
  assert.equal(await js("getComputedStyle(document.querySelector('.editor')).animationName"),'none');
  await js("document.querySelector('.tabs button').focus()");
  win.webContents.sendInputEvent({type:'keyDown',keyCode:'Right'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Right'});await wait(150);
  assert.equal(await js("getComputedStyle(document.activeElement).outlineStyle"),'solid',await js("JSON.stringify({element:document.activeElement.outerHTML.slice(0,400),focus:document.hasFocus(),visible:document.activeElement.matches(':focus-visible')})"));
  win.webContents.debugger.detach();
  const result={status:'passed',checks:['light-dark-theme','dialog-focus','modal-tab-containment','escape-close','focus-restoration','reduced-motion','keyboard-outline']};
  fs.writeFileSync(path.resolve('.local/contest-acceptance/a11y-result.json'),JSON.stringify(result,null,2));
  console.log('CONTEST THEME AND KEYBOARD CHECKS PASSED');app.quit();
 }catch(e){console.error(e);app.exit(1)}
});
