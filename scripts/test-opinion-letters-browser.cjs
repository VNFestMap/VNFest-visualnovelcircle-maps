/* Isolated browser interaction tests with synthetic API fixtures. */
const {app,BrowserWindow}=require('electron');
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),output=path.join(os.tmpdir(),'vnfest-opinion-browser-20261028');
const preview=process.argv.includes('--preview');
fs.mkdirSync(output,{recursive:true});app.setPath('userData',path.join(output,'profile'));
let loggedIn=true,failSubmit=false,posts=[],updates=[];
const sample={id:'a'.repeat(32),submitted_at:'2026-10-28T08:00:00Z',category:'other',title:'<img src=x onerror="window.injected=true">',content:'<script>window.injected=true</script>\n合成测试来信，不涉及真实成员。',identity_mode:'anonymous',user_id:null,account_name:null,club_name:'',contact:'<b>测试联系方式</b>',status:'pending',internal_note:''};
if(preview){sample.title='交流机制建议（示例）';sample.content='建议按月整理活动信息，并统一发布联络方式。此记录仅用于本地界面预览。';sample.contact='';}
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://localhost');
 if(url.pathname==='/api/opinion_letters.php'){
  const action=url.searchParams.get('action');let body='';req.on('data',chunk=>body+=chunk);req.on('end',()=>{
   res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store');
   if(action==='session'){res.statusCode=loggedIn?200:401;return res.end(JSON.stringify(loggedIn?{success:true,name:'测试成员',admin:true}:{success:false}));}
   if(action==='submit'){posts.push(JSON.parse(body));res.statusCode=failSubmit?401:200;return res.end(JSON.stringify(failSubmit?{success:false,message:'登录已失效'}:{success:true,id:'b'.repeat(32)}));}
   if(action==='list')return res.end(JSON.stringify({success:true,data:[sample],total:1}));
   if(action==='update'){updates.push(JSON.parse(body));return res.end('{"success":true}');}
   res.statusCode=404;res.end('{}');
  });return;
 }
 if(url.pathname==='/api/auth.php'){
  res.setHeader('Content-Type','application/json');
  if(url.searchParams.get('action')==='oauth_config')return res.end('{"success":true,"qq_configured":true,"discord_configured":true}');
  if(url.searchParams.get('action')==='login_local'){let body='';req.on('data',chunk=>body+=chunk);return req.on('end',()=>{const input=JSON.parse(body);if(input.password==='correct-password'){loggedIn=true;res.end('{"success":true}');}else{res.statusCode=401;res.end('{"success":false,"message":"账号或密码错误"}');}});}
  return res.end(JSON.stringify({logged_in:true,success:true,user:{id:2,role:'super_admin',username:'preview-admin',nickname:'预览管理员'},memberships:[]}));
 }
 if(url.pathname.startsWith('/api/')){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({success:true,data:[],stats:{},meta:{}}));}
 const file=path.join(root,url.pathname);if(!file.startsWith(root+path.sep)||!fs.existsSync(file)){res.writeHead(404);return res.end();}
 res.setHeader('Content-Type',({'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8'})[path.extname(file)]||'text/plain');
 let content=fs.readFileSync(file);
 if(preview&&path.extname(file)==='.html')content=content.toString().replace('<body>','<body><aside style="padding:7px 18px;background:#e6edf5;color:#315b9c;text-align:center;font:12px/1.7 sans-serif">本地前端预览 · 使用模拟账号，提交不写入数据库</aside>');
 res.end(content);
});
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
app.whenReady().then(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base=`http://127.0.0.1:${server.address().port}`;
 if(preview){console.log(JSON.stringify({preview:base+'/opinion-letter.html',admin:base+'/admin/opinion-letters.html'}));return;}
 const win=new BrowserWindow({show:false,width:1440,height:1000,webPreferences:{contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}}),js=code=>win.webContents.executeJavaScript(code);
 const errors=[];win.webContents.on('console-message',(_event,level,message)=>{if(level>=3)errors.push(message);});
 try{
  await win.loadURL(base+'/opinion-letter.html');await pause(350);
  assert.equal(await js('document.getElementById("letterForm").hidden'),false);
  assert.equal(await js('document.querySelector("input[name=identity_mode]:checked").value'),'anonymous');
  assert.equal(await js('document.querySelector("#contact, #clubName, .privacy")'),null);
  assert.equal(await js('[...document.scripts].some(s=>s.src.includes("analytics"))'),false);
  fs.writeFileSync(path.join(output,'desktop.png'),(await win.webContents.capturePage()).toPNG());
  await js(`document.querySelector('input[value=signed]').click();document.getElementById('title').value='浏览器合成测试';document.getElementById('content').value='这是一封完整的浏览器合成测试来信。😀';document.getElementById('consent').checked=true;`);
  assert.match(await js('document.getElementById("identityHint").textContent'),/测试成员/);
  failSubmit=true;await js('document.getElementById("submitLetter").click()');await pause(250);
  assert.match(await js('document.getElementById("formMessage").textContent'),/登录已失效/);
  assert.equal(await js('document.getElementById("content").value'),'这是一封完整的浏览器合成测试来信。😀');
  failSubmit=false;await js('document.getElementById("submitLetter").click();document.getElementById("submitLetter").click()');await pause(250);
  assert.equal(posts.length,2);assert.equal(posts[0].request_id,posts[1].request_id);
  assert.equal('club_name' in posts[0],false);assert.equal('contact' in posts[0],false);
  assert.equal(await js('document.getElementById("receiptID").value'),'b'.repeat(32));
  await js('document.getElementById("anotherLetter").click()');
  assert.equal(await js('document.getElementById("content").value'),'');
  win.setSize(390,844);await pause(120);assert.equal(await js('document.documentElement.scrollWidth <= innerWidth'),true);
  assert.equal(await js('getComputedStyle(document.querySelector(".introduction>.topics")).display'),'none');
  await js('document.querySelector("[data-info-section]").click()');
  assert.equal(await js('document.getElementById("infoDialog").open'),true);
  assert.equal(await js('document.getElementById("infoDialogTitle").textContent'),'征集范围');
  assert.equal(await js('document.querySelectorAll("#infoDialogContent li").length'),5);
  await pause(150);
  fs.writeFileSync(path.join(output,'mobile-info-dialog.png'),(await win.webContents.capturePage()).toPNG());
  await js('document.getElementById("closeInfoDialog").click();document.querySelectorAll("[data-info-section]")[1].click()');
  assert.match(await js('document.getElementById("infoDialogContent").textContent'),/2026 年 12 月/);
  win.webContents.sendInputEvent({type:'keyDown',keyCode:'Escape'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Escape'});await pause(80);
  assert.equal(await js('document.getElementById("infoDialog").open'),false);
  await js('document.querySelector("[data-info-section]").dispatchEvent(new MouseEvent("click",{bubbles:true,detail:1}))');await pause(50);
  assert.equal(await js('document.getElementById("infoDialog").hasAttribute("data-instant")'),false);
  assert.equal(await js('document.getElementById("infoDialog").getAnimations().length > 0'),true);
  await js('document.getElementById("closeInfoDialog").dispatchEvent(new MouseEvent("click",{bubbles:true,detail:1}));document.querySelector("[data-info-section]").dispatchEvent(new MouseEvent("click",{bubbles:true,detail:1}))');await pause(260);
  assert.equal(await js('document.getElementById("infoDialog").open'),true);
  win.webContents.debugger.attach('1.3');
  await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  await pause(50);
  assert.equal(await js('getComputedStyle(document.getElementById("infoDialog")).transform'),'none');
  await js('document.getElementById("closeInfoDialog").click()');
  await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia',{features:[]});win.webContents.debugger.detach();
  fs.writeFileSync(path.join(output,'mobile.png'),(await win.webContents.capturePage()).toPNG());
  await js('window.scrollTo({top:document.getElementById("write").getBoundingClientRect().top + window.scrollY - 16,behavior:"instant"})');await pause(100);
  fs.writeFileSync(path.join(output,'mobile-form.png'),(await win.webContents.capturePage()).toPNG());
  await js('window.scrollTo({top:document.body.scrollHeight,behavior:"instant"})');await pause(100);
  fs.writeFileSync(path.join(output,'mobile-submit.png'),(await win.webContents.capturePage()).toPNG());
  loggedIn=false;await win.loadURL(base+'/opinion-letter.html');await pause(200);assert.equal(await js('document.getElementById("loginPrompt").hidden'),false);assert.equal(await js('document.getElementById("letterForm").hidden'),false);
  await js(`document.getElementById('title').value='匿名测试标题';document.getElementById('content').value='不登录时提交的模拟测试正文。';document.getElementById('consent').checked=true;document.getElementById('letterForm').requestSubmit()`);await pause(200);
  assert.equal(posts.at(-1).identity_mode,'anonymous');assert.equal(await js('document.getElementById("receipt").hidden'),false);await js(`document.getElementById('anotherLetter').click()`);
  await js(`document.querySelector('input[value=signed]').click()`);assert.equal(await js('document.getElementById("loginDialog").open'),true);await js(`document.getElementById('closeLogin').click()`);await pause(150);assert.equal(await js("document.querySelector('input[name=identity_mode]:checked').value"), 'anonymous');
  await js(`document.getElementById('openLogin').click();document.getElementById('modalUsername').value='测试成员';document.getElementById('modalPassword').value='wrong';document.getElementById('modalLoginForm').requestSubmit()`);await pause(200);
  assert.equal(await js('document.getElementById("oauthQQ").hidden'),false);assert.equal(await js('document.getElementById("oauthDiscord").hidden'),false);
  assert.equal(await js('document.getElementById("loginDialog").open'),true);assert.match(await js('document.getElementById("loginError").textContent'),/错误/);
  await js(`document.getElementById('modalPassword').value='correct-password';document.getElementById('modalLoginForm').requestSubmit()`);await pause(250);
  assert.equal(await js('document.getElementById("loginDialog").open'),false);assert.equal(await js('document.getElementById("letterForm").hidden'),false);assert.equal(await js('document.getElementById("modalPassword").value'),'');
  await js(`document.getElementById('content').value='授权期间保留的测试内容';document.getElementById('openLogin').click();window.open=(url)=>{window.testOAuthURL=url;return {closed:false}};document.getElementById('oauthQQ').click()`);
  assert.match(await js('window.testOAuthURL'),/action=qq_auth&mode=login/);
  await pause(2200);assert.equal(await js('document.getElementById("loginDialog").open'),false);assert.equal(await js('document.getElementById("content").value'),'授权期间保留的测试内容');
  loggedIn=true;win.setSize(1280,950);await win.loadURL(base+'/admin/opinion-letters.html');await pause(250);
  assert.equal(await js('Boolean(window.injected)'),false);assert.match(await js('document.querySelector(".letter-body").textContent'),/<script>/);
  await js(`document.querySelector('details').open=true;document.querySelector('textarea').value='合成内部备注';document.querySelector('.admin-actions select').value='following';document.querySelector('.admin-actions button').click()`);await pause(250);
  assert.equal(updates[0].status,'following');assert.equal(updates[0].internal_note,'合成内部备注');
  fs.writeFileSync(path.join(output,'admin.png'),(await win.webContents.capturePage()).toPNG());
  win.setSize(390,844);await pause(100);assert.equal(await js('document.documentElement.scrollWidth <= innerWidth'),true);
  assert.equal(await js('localStorage.length'),0);assert.deepEqual(errors,[]);
  win.webContents.debugger.attach('1.3');await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  win.setSize(1280,950);await win.loadURL(base+'/admin/reviews.html?module=opinion-letters');await pause(1200);
  assert.equal(await js('document.getElementById("module-opinion-letters").classList.contains("active")'),true);
  assert.equal(await js('document.querySelectorAll("#opinion-letterList .admin-letter").length'),1);
  assert.equal(await js('Boolean(window.injected)'),false);
  await js(`document.querySelector('#opinion-letterList details').open=true;document.querySelector('#opinion-letterList textarea').value='审核中心测试备注';document.querySelector('#opinion-letterList select').value='following';document.querySelector('#opinion-letterList button').click()`);await pause(200);
  assert.equal(updates.at(-1).internal_note,'审核中心测试备注');
  await js(`document.getElementById('opinion-filterStatus').value='following';document.getElementById('opinion-filters').requestSubmit()`);await pause(200);
  assert.equal(await js('document.querySelectorAll("#opinion-letterList .admin-letter").length'),1);
  await pause(500);
  fs.writeFileSync(path.join(output,'reviews-integrated.png'),(await win.webContents.capturePage()).toPNG());
  console.log(JSON.stringify({success:true,checks:['anonymous default','signed identity preview','session expiry preserves content','idempotent retry','double click','receipt','guest login','desktop/mobile layout','admin text-only rendering','admin save','no persistent drafts'],screenshots:output}));
 }finally{win.destroy();server.close();app.quit();}
}).catch(error=>{console.error(error);server.close();app.exit(1);});
