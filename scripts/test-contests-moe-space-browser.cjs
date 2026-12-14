const {app,BrowserWindow}=require('electron'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
app.setPath('userData',path.resolve('.local/contest-moe-space-browser'));
const wait=ms=>new Promise(r=>setTimeout(r,ms)),out=path.resolve('.local/contest-acceptance');
app.whenReady().then(async()=>{
 const w=new BrowserWindow({show:false,width:1440,height:900,webPreferences:{sandbox:true,offscreen:true,backgroundThrottling:false}}),js=s=>w.webContents.executeJavaScript(s,true),rows=[];
 try{
  await w.loadURL('http://127.0.0.1:18091/contests/be64ed43f1f56273584e75e99fc5f647/');
  for(let i=0;i<100;i++){if(await js("!!document.querySelector('.duel')"))break;await wait(100)}
  // Already-issued browser participation is optional; density is measured without hiding its entry.
  for(const width of [1440,1080,768,390]){
   w.setContentSize(width,900);await wait(500);await js('window.scrollTo(0,0)');
   const m=await js("(()=>{const c=[...document.querySelectorAll('.duel .ballot-item')],r=c.map(x=>x.getBoundingClientRect());return {width:innerWidth,overflow:document.documentElement.scrollWidth>innerWidth+1,cardTop:r[0].top,heights:r.map(x=>x.height),buttonBottoms:c.map(x=>x.querySelector('.ballot-actions').getBoundingClientRect().bottom),columns:getComputedStyle(document.querySelector('.duel')).gridTemplateColumns.split(' ').length}})()");
   assert(!m.overflow);assert.equal(m.columns,2);assert(Math.abs(m.buttonBottoms[0]-m.buttonBottoms[1])<=1);assert(m.heights.every(h=>h<=(width===390?230:150)),JSON.stringify(m));assert(m.cardTop<(width===390?610:600),JSON.stringify(m));rows.push(m);
   fs.writeFileSync(path.join(out,'moe-space-'+width+'.png'),(await w.webContents.capturePage()).toPNG());
  }
  fs.writeFileSync(path.join(out,'moe-space-result.json'),JSON.stringify({status:'passed',rows},null,2));console.log(JSON.stringify(rows));app.quit();
 }catch(e){console.error(e);app.exit(1)}
});
