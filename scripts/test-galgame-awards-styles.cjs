const {app,BrowserWindow}=require('electron');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const base=process.env.GALGAME_TOOL_BASE_URL||'http://127.0.0.1:4173';
app.whenReady().then(async()=>{
 const win=new BrowserWindow({width:1180,height:1000,useContentSize:true,show:false,webPreferences:{partition:'style-test-'+Date.now(),backgroundThrottling:false}});
 const run=s=>win.webContents.executeJavaScript(typeof s==='function'?'('+s.toString()+')()':s,true);
 const wait=async s=>{for(let i=0;i<600;i++){if(await run(s))return;await new Promise(r=>setTimeout(r,100));}throw Error('Timeout '+s)};
 try{
 await win.loadURL(base+'/tools/GalgameTool/?styles-test=1#awards');
 await wait('typeof html2canvas==="function"');
 await run(()=>{
 const cv=document.createElement('canvas');cv.width=400;cv.height=200;const ctx=cv.getContext('2d');ctx.fillStyle='#24a35d';ctx.fillRect(0,0,400,200);
 const work={id:'demo',title:'亚托莉 · 测试长标题 '.repeat(3),source:'manual',image:cv.toDataURL()};
 const data={version:1,year:new Date().getFullYear(),decoration:'book',signature:'旧版署名',works:[work],ranks:['demo',null,null],prizes:Array.from({length:8},(_,i)=>({name:'最佳音乐 '+i,work:i%2?'demo':null,recipient:'曲目名称',note:'获奖评语。'.repeat(10)}))};
 localStorage.setItem('vnfest:galgame-awards:'+data.year,JSON.stringify(data));
 });await win.reload();await wait('document.querySelectorAll("#awardsCategories article").length===8');
 assert.equal(await run('document.querySelector("#awardsStyle").value'),'classic');
 await run(()=>document.querySelector('.awards-art-trigger').click());
 await wait('document.querySelectorAll(".awards-art-choice").length===58');
 await run(()=>[...document.querySelectorAll('.awards-art-choice')].find(b=>b.textContent.includes('牧濑红莉栖')).click());
 await run(()=>document.querySelector('.awards-identity').click());
 await run(()=>{document.querySelector('#awardsUsername').value='夜航';document.querySelector('#awardsIdentityForm').requestSubmit()});
 // Exercise the upload through the ordinary file input.
 await run(async()=>{
 document.querySelector('#awardsIdentityOpen').click();
 const response=await fetch('./assets/chibi/kurisu.webp');const file=new File([await response.blob()],'avatar.webp',{type:'image/webp'});
 const dt=new DataTransfer();dt.items.add(file);const input=document.querySelector('#awardsAvatarFile');input.files=dt.files;input.dispatchEvent(new Event('change'));
 });await wait('document.querySelector("#awardsAvatarPreview").naturalWidth>0');
 await run(()=>document.querySelector('#awardsIdentityForm').requestSubmit());
 for(const style of ['classic','journal','cinema','album']){
  for(const width of [390,1180]){
   win.setContentSize(width,1000);
   await wait('innerWidth==='+width);
   await run("document.querySelector('#awardsStyle').value='"+style+"';document.querySelector('#awardsStyle').dispatchEvent(new Event('change'))");
   if(style!=='classic'){
    const yearFonts={journal:'Georgia',cinema:'Bodoni MT',album:'Trebuchet MS'};
    const fontFamily=await run("getComputedStyle(document.querySelector('.awards-paper-year')).fontFamily");
    assert.equal(fontFamily.split(',')[0].replace(/[\"']/g,'').trim(),yearFonts[style],style+' uses its own year font');
   }
   const layout=await run(()=>{
    const rect=selector=>document.querySelector(selector)?.getBoundingClientRect().toJSON();
    return {title:rect('.awards-paper-head h2'),year:rect('.awards-paper-year'),
      art:rect('.awards-art-trigger'),author:rect('.awards-author'),footer:rect('.awards-paper-footer'),
      cover:rect('[data-cover-slot=hero]'),caption:rect('[data-rank="1"] .awards-rank-copy'),
      prizeCover:rect('.awards-prize:has(.awards-cover) .awards-cover'),prizeCopy:rect('.awards-prize:has(.awards-cover) .awards-prize-copy')};
   });
   if(style!=='classic') assert.ok(layout.title.right<=layout.year.left+3,style+' year beside title');
   else assert.ok(layout.year.bottom<=layout.title.top+1,'classic year above title');
   assert.ok(layout.art.left>=layout.author.right-2,style+' chibi next to author');
   assert.ok(Math.abs(layout.author.left-layout.footer.left)<2 && Math.abs(layout.art.right-layout.footer.right)<2,style+' footer ends');
   if(style==='journal') assert.ok(layout.prizeCover.right<=layout.prizeCopy.left+2,'journal award cover stays in its column');
   if(style==='journal'||style==='album'){
    if(width>600)assert.ok(layout.cover.right<=layout.caption.x+2,style+' split champion');
    else assert.ok(layout.cover.bottom<=layout.caption.y+2,style+' stacked champion '+JSON.stringify(layout));
   }
   for(const theme of ['dark','light']){
    await run("document.documentElement.dataset.theme='"+theme+"'");
    assert.equal(await run('document.documentElement.scrollWidth<=innerWidth'),true,style+' '+width);
   }
  }
  await wait('document.querySelector(".awards-paper-art").naturalWidth>0 && document.querySelector(".awards-avatar").naturalWidth>0');
  await run(()=>{
   const old=window.html2canvas;
   window.html2canvas=(paper,options)=>{
    window.html2canvas=old;window.points=[];
    window.yearFontInExport=getComputedStyle(paper.querySelector('.awards-paper-year')).fontFamily.replace(/"/g,'');
    const origin=paper.getBoundingClientRect();
    for(const selector of ['[data-cover-slot=hero]','.awards-prize:last-child h4','.awards-paper-art','.awards-avatar','.awards-identity span']){
      const b=paper.querySelector(selector).getBoundingClientRect();
      points.push({selector,x:(b.x-origin.x)*options.scale,y:(b.y-origin.y)*options.scale,w:b.width*options.scale,h:b.height*options.scale});
    }
    return old(paper,options);
   };document.querySelector('#awardsExportPng').click();
  });
  await wait('document.querySelector("#awardsPreviewPages img")?.naturalWidth>0');
  if(style!=='classic') assert.ok((await run('yearFontInExport')).startsWith({journal:'Georgia',cinema:'Bodoni MT',album:'Trebuchet MS'}[style]),style+' year font kept in export');
  const result=await run(async()=>{
   const img=document.querySelector('#awardsPreviewPages img');const bitmap=await createImageBitmap(await(await fetch(img.src)).blob());
   const c=document.createElement('canvas');c.width=bitmap.width;c.height=bitmap.height;const ctx=c.getContext('2d');ctx.drawImage(bitmap,0,0);
   const probes=points.map(p=>{const pixels=ctx.getImageData(Math.floor(p.x),Math.floor(p.y),Math.max(1,Math.floor(p.w)),Math.max(1,Math.floor(p.h))).data;const colors=new Set();let green=false;for(let i=0;i<pixels.length;i+=4){colors.add(pixels[i]+','+pixels[i+1]+','+pixels[i+2]);green ||= pixels[i+1]>125 && pixels[i]<65 && pixels[i+2]<120}return {...p,colors:colors.size,green}});
   const blob=await(await fetch(img.src)).blob();const b64=await new Promise(r=>{const reader=new FileReader();reader.onload=()=>r(reader.result.split(',')[1]);reader.readAsDataURL(blob)});
   return {width:bitmap.width,height:bitmap.height,probes,bg:[...ctx.getImageData(20,20,1,1).data],b64};
  });
  for(const p of result.probes){assert.ok(p.selector.includes('hero')?p.green:p.colors>1,p.selector+' '+style+' '+JSON.stringify(p));assert.ok(p.y+p.h<result.height+2,p.selector)}
  assert.equal(result.width,1560);if(style==='cinema')assert.ok(result.bg[0]<40);
  fs.writeFileSync(path.join(os.tmpdir(),'vnfest-awards-'+style+'.png'),Buffer.from(result.b64,'base64'));
  console.log(style+': '+result.width+' × '+result.height+' PNG, actual pixels for champion, last award, character, avatar and username passed');
  await run(()=>document.querySelector('#awardsPreview [data-awards-close]').click());
 }
 await win.reload();await wait('document.querySelector("#awardsPaper").dataset.style==="album"');
 assert.equal(await run('document.querySelector(".awards-signature,#awardsSignatureDialog")'),null);
 assert.equal(await run('document.querySelector(".awards-identity span").textContent'),'夜航');
 await run(()=>{
   window.confirm=()=>true;
   HTMLAnchorElement.prototype.click=function(){window.exportedJson=fetch(this.href).then(r=>r.json())};
   document.querySelector('#awardsExportJson').click();
 });
 const json=await run('exportedJson');
 assert.equal(json.style,'album');assert.ok(!Object.hasOwn(json,'signature'));
 assert.equal(json.username,'夜航');assert.ok(json.avatar.startsWith('data:image/'));
 const year=json.year;
 await run("document.querySelector('#awardsYear').value="+(year-1)+";document.querySelector('#awardsYearForm').requestSubmit()");
 assert.equal(await run('document.querySelector("#awardsStyle").value'),'classic');
 await run("document.querySelector('#awardsYear').value="+year+";document.querySelector('#awardsYearForm').requestSubmit()");
 await run("window.roundTrip="+JSON.stringify(json));
 await run(()=>{
   const file=new File([JSON.stringify(roundTrip)],'board.json',{type:'application/json'});
   const files=new DataTransfer();files.items.add(file);
   const input=document.querySelector('#awardsJsonFile');input.files=files.files;input.dispatchEvent(new Event('change'));
 });
 await wait('document.querySelector("#awardsStatus").textContent.includes("草稿已保存")');
 assert.equal(await run('document.querySelector(".awards-identity span").textContent'),'夜航');
 assert.equal(await run('document.querySelector(".awards-signature,#awardsSignatureDialog")'),null);
 await run(()=>document.querySelector('#awardsDecoration').click());
 await wait('[...document.querySelectorAll(".awards-art-choice")].some(e=>e.textContent.includes("Ghost"))');
 await run(()=>[...document.querySelectorAll('.awards-art-choice')].find(e=>e.textContent.includes('Ghost')).click());
 await win.reload();
 await wait('document.querySelector(".awards-paper-art")?.src.includes("ghost__9_nine.webp") && document.querySelector(".awards-paper-art").naturalWidth>0');
 await run(()=>{document.querySelector('#awardsDecoration').click()});
 await wait('document.querySelectorAll(".awards-art-choice").length===58');
 await run(()=>[...document.querySelectorAll('.awards-art-choice')].find(e=>e.textContent.includes('关闭插图')).click());
 assert.equal(await run('document.querySelector(".awards-paper-art")===null'),true);
 console.log('Old JSON defaults, legacy character, refresh persistence, popup via art, avatar upload and off option passed');
 }catch(e){console.error(e);process.exitCode=1}finally{win.destroy();app.exit(process.exitCode||0)}
});

