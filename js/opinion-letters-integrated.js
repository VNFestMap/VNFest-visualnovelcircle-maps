(() => {
 'use strict';
 const $=id=>document.getElementById(id),api='/api/opinion_letters.php?action=';
 const categories={communication:'交流与联络',cooperation:'活动与合作',rules:'规则与公开',future:'未来发展',other:'其他事项'};
 const statuses={pending:'待整理',following:'跟进中',resolved:'已处理',deferred:'暂缓处理'};
 let page=1,total=0,activeFilters='',generation=0;
 function node(tag,text,className){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(className)n.className=className;return n;}
 function notify(text){$('opinion-adminMessage').textContent=text;}
 function unauthorized(status){notify(status===401?'请先使用超级管理员账号登录。':'需要超级管理员权限。');const a=node('a','前往登录');a.href='/login.html?redirect=admin/reviews.html%3Fmodule%3Dopinion-letters';$('opinion-adminMessage').append(a);}
 function render(record){
  const card=node('article',undefined,'admin-letter');
  card.append(node('div',`${categories[record.category]} · ${record.identity_mode==='anonymous'?'匿名':`账号署名：${record.account_name}（ID ${record.user_id}）`} · ${new Date(record.submitted_at).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})}`,'letter-meta'));
  card.append(node('h2',record.title),node('div',`回执 ${record.id}`,'letter-meta'),node('div',record.content,'letter-body'));
  if (record.club_name || record.contact) card.append(node('p',`同好会：${record.club_name||'未填写'}　｜　联系方式：${record.contact||'未填写'}`,'letter-meta'));
  const details=node('details');details.append(node('summary',`处理记录 · ${statuses[record.status]}`));
  const label=node('label','内部备注（最多 10000 字）'),note=node('textarea');note.value=record.internal_note;note.id=`note-${record.id}`;label.htmlFor=note.id;
  const actions=node('div',undefined,'admin-actions'),select=node('select');select.setAttribute('aria-label','处理状态');
  for(const [value,text]of Object.entries(statuses)){const option=node('option',text);option.value=value;select.append(option);}select.value=record.status;
  const save=node('button','保存处理记录','button'),result=node('span','','hint');save.type='button';result.setAttribute('role','status');
  save.addEventListener('click',async()=>{
   if(Array.from(note.value).length>10000){result.textContent='备注超过 10000 字。';return;}save.disabled=true;result.textContent='正在保存…';
   try{const response=await fetch(api+'update',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:record.id,status:select.value,internal_note:note.value})});const data=await response.json();if(!response.ok||!data.success)throw new Error(data.message||'保存失败');result.textContent='已保存';details.querySelector('summary').textContent=`处理记录 · ${statuses[select.value]}`;}
   catch(error){result.textContent=`${error.message||'网络错误'}，当前备注已保留，请重试。`;}finally{save.disabled=false;}
  });actions.append(select,save,result);details.append(label,note,actions);card.append(details);return card;
 }
 async function load(){
  const version=++generation;notify('正在加载…');$('opinion-letterList').replaceChildren();$('opinion-export').disabled=true;$('opinion-previous').disabled=true;$('opinion-next').disabled=true;
  try{const response=await fetch(`${api}list&${activeFilters}&page=${page}`,{credentials:'same-origin',cache:'no-store'}),data=await response.json();if(version!==generation)return;if(response.status===401||response.status===403){unauthorized(response.status);return;}if(!response.ok||!data.success)throw new Error(data.message||'读取失败');total=data.total;for(const record of data.data)$('opinion-letterList').append(render(record));notify(total?`共 ${total} 封信件，以下为当前筛选结果。`:'当前没有符合条件的信件。');$('opinion-pageInfo').textContent=`${page} / ${Math.max(1,Math.ceil(total/50))}`;$('opinion-previous').disabled=page<=1;$('opinion-next').disabled=page*50>=total;$('opinion-export').disabled=false;}
  catch(error){if(version===generation)notify(`${error.message||'网络异常'}，请点击筛选重试。`);}
 }
 $('opinion-filters').addEventListener('submit',e=>{e.preventDefault();page=1;activeFilters=new URLSearchParams(new FormData($('opinion-filters'))).toString();load();});
 $('opinion-previous').addEventListener('click',()=>{page--;load();});$('opinion-next').addEventListener('click',()=>{page++;load();});
 $('opinion-export').addEventListener('click',async()=>{
  if(!confirm('导出文件包含私密正文、联系方式及内部备注。确认导出当前筛选结果并妥善保管？'))return;$('opinion-export').disabled=true;
  try{const response=await fetch(api+'export&'+activeFilters,{credentials:'same-origin',cache:'no-store'});if(!response.ok)throw new Error('导出失败，请确认登录状态后重试');const url=URL.createObjectURL(await response.blob()),a=node('a');a.href=url;a.download='vnfestcn-opinion-letters.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);notify('已导出当前筛选结果，请妥善保管文件。');}
  catch(error){notify(error.message||'导出失败，请重试');}finally{$('opinion-export').disabled=false;}
 });window.loadOpinionLetters=load;
})();
