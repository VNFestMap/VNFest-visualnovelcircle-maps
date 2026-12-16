<script>
 import {onMount,tick} from 'svelte';
 import Button from './components/shirone/Button.svelte';
 import Card from './components/shirone/Card.svelte';
 import {resolveScheme} from './mc-utils';
 import {twelvePalette} from './twelve-theme.js';
 import {DEFAULT_EMBLEM,resolveContestTemplate,templateCssVariables} from './contest-template.js';
 import {contestMotion,switchTwelveView} from './twelve-motion.js';
 import QRCode from 'qrcode';
 import Hall from './Hall.svelte';
 import Participation from './Participation.svelte';
 import ContestHeader from './components/ContestHeader.svelte';
 import SmoothTabs from './components/SmoothTabs.svelte';
 import CatalogBrowser from './components/CatalogBrowser.svelte';
 import EntryImage from './components/EntryImage.svelte';
 import EntryPager from './components/EntryPager.svelte';
 import {canManageContest,contestRulesLocked} from './admin/adminModel.js';
 import {stageName,unitName,regionName,readableError,contestFlow} from './presentation.js';
 let {mode='public',kind=''}=$props();
 let loading=$state(true),featureDisabled=$state(false),busy=$state(false),error=$state(''),message=$state(''),csrf='',auth=$state(null),clubs=$state([]),club=$state(''),country=$state('china'),events=$state([]),event=$state(null),tab=$state('basic'),listVisible=$state(true),dark=$state(false);
 let openingSlug=$state(''),routeSerial=0;
 let form=$state({title:'',description:'',type:kind||'moe',rules:rules(kind||'moe'),deadline:datetime(Date.now()+3*864e5),round_seconds:86400});
 let query=$state(''),searching=$state(false),searchResults=$state([]),sources=$state({}),chosen=$state([]),values=$state({}),ready=$state(false),code=$state(''),unitID=$state(''),reason=$state(''),preview=$state(null),dialog=$state(''),qr=$state(''),codes=$state([]),codeList=$state([]),operations=$state([]),decisions=$state({}),order=$state(''),manualTitle=$state(''),editEntry=$state(null),ordered=$state([]),expiry=$state(datetime(Date.now()+7*864e5)),codeCount=$state(10);
 let modalElement,host,editorElement,panelScroller,notificationTimer;
 let adminData=$state(false);
 const sections=[['basic','基本信息'],['rules','参与规则'],['schedule','阶段安排'],['entries','名单'],['round','轮次'],['publish','发布']].map(([id,label])=>({id,label}));
 function chapter(id){tab=id;panelScroller?.scrollTo({top:0,behavior:'instant'});}
 let embedded=$derived(mode!=='public'&&window.parent!==window);
 let twelve=$derived(kind==='twelve'||(mode==='public'?(event?.type==='twelve'||event?.rules.module==='bracket'):form.type==='twelve'));
 let template=$derived(event?resolveContestTemplate(event):null);
 $effect(()=>{dark;twelve;applyTheme()});
 let managerPageEntries=$state([]);
 const labels={draft:'草稿',active:'进行中',paused:'已暂停',completed:'已结束',nomination:'提名',qualify:'海选',moe:'淘汰赛',groups:'分组投票',final:'最终决选',medals:'决赛与季军赛',runoff:'平票加赛',open:'开放',ready:'待开启',closed:'已结束',tie:'待处理平票',settled:'已结算'};
 let manager=$derived(mode!=='public'),stage=$derived(event?.stages?.find(s=>s.id===event.current)),unit=$derived(stage?.units?.find(u=>u.id===unitID)||stage?.units?.[0]),entries=$derived(Object.fromEntries((event?.entries||[]).map(x=>[x.id,x]))),shareURL=$derived(event?`${location.origin}/contests/${event.slug}/`:'');
 function rules(type){return {mode:'votes',identity:'anonymous',count:type==='moe'?32:24,max_select:3,nomination_limit:5,visibility:'round_end',members_only:false}}
 function datetime(ms){const d=new Date(ms);return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16)}
 function notify(text){message=text;clearTimeout(notificationTimer);notificationTimer=setTimeout(()=>message='',4000)}
 async function api(path,body,method='POST'){const multipart=typeof FormData!=='undefined'&&body instanceof FormData;const hasBody=body!==undefined;const headers=hasBody?{'X-Contest-CSRF':csrf,...(multipart?{}:{'Content-Type':'application/json'})}:{};const r=await fetch('/api/contests/v1/'+path,{method:hasBody?method:'GET',credentials:'same-origin',headers,body:hasBody?(multipart?body:JSON.stringify(body)):undefined});let d;try{d=await r.json()}catch{throw Error('服务响应无效')};if(!r.ok||!d.success){const e=new Error(d.message||'请求失败');e.code=d.code;throw e};return d.data}
 async function action(fn){if(busy)return;busy=true;error='';try{return await fn()}catch(e){error=readableError(e);return false}finally{busy=false}}
 function theme(){dark=!dark;localStorage.setItem('contest-theme',dark?'dark':'light');applyTheme()}
 function applyTheme(){document.documentElement.dataset.theme=dark?'dark':'light';document.documentElement.dataset.contestType=twelve?'twelve':'moe';document.documentElement.style.colorScheme=dark?'dark':'light';if(embedded){document.documentElement.dataset.contestEmbedded='true';return}for(const [k,v]of Object.entries(resolveScheme(25,dark,'tonalSpot','2025')))if(v)document.documentElement.style.setProperty('--'+k.replace(/[A-Z]/g,c=>'-'+c.toLowerCase()),v);for(const [k,v]of Object.entries(twelvePalette(dark)))document.documentElement.style.setProperty('--'+k,v)}
 function changeType(type){const previous=rules(form.type).count;form={...form,type,rules:{...form.rules,mode:type==='moe'?'votes':form.rules.mode,count:form.rules.count===previous?rules(type).count:Math.min(128,Math.max(type==='twelve'?12:4,form.rules.count))}}}
 async function loadList(){if(!club)return;events=await api(`events?manage=1&club_id=${encodeURIComponent(club)}&country=${encodeURIComponent(country)}${kind?'&type='+kind:''}`)}
 async function load(id,asAdmin=false){const useManage=manager||asAdmin;const data=await api(`events/${encodeURIComponent(id)}${useManage?'/manage':''}`);event=data;if(!manager){ready=!!data.participating;adminData=Boolean(asAdmin);return}adminData=false;form={title:data.title,description:data.description,type:data.type,rules:JSON.parse(JSON.stringify(data.rules)),deadline:datetime(data.nomination_deadline*1000),round_seconds:data.round_seconds};chosen=[];unitID=data.stages?.find(s=>s.id===data.current)?.units?.[0]?.id||'';loadValues();listVisible=false;await tick();if(embedded){tab='basic';panelScroller?.scrollTo({top:0,behavior:'instant'})}const item=host?.querySelector('.event-item.active'),list=item?.parentElement;if(list)list.scrollTop+=item.getBoundingClientRect().top-list.getBoundingClientRect().top-16}
 function loadValues(){const u=event?.stages?.find(s=>s.id===event.current)?.units?.find(u=>u.id===unitID);values={...(u?.ballot?.values||{})}}
 function eventSlugFromPath(pathname=location.pathname){
   const parts=pathname.split('/').filter(Boolean);
   if(parts[0]!=='contests'||parts.length<2||parts[1]==='index.html')return '';
   try{return decodeURIComponent(parts[1])}catch{return ''}
 }
 async function openEvent(item){
   if(manager||kind){location.assign('/contests/'+encodeURIComponent(item.slug||item.id)+'/');return}
   if(openingSlug)return;
   const key=item.slug||item.id,serial=++routeSerial;
   openingSlug=key;error='';
   try{
     const data=await api(`events/${encodeURIComponent(key)}`);
     if(serial!==routeSerial)return;
     await switchTwelveView(async()=>{
       if(serial!==routeSerial)return;
       history.pushState({...(history.state||{}),contestRoute:true},'','/contests/'+encodeURIComponent(data.slug||data.id)+'/');
       event=data;ready=!!data.participating;adminData=false;loading=false;
       await tick();
     });
   }catch(loadError){if(serial===routeSerial)error=readableError(loadError)}
   finally{if(serial===routeSerial)openingSlug=''}
 }
 async function leaveEvent(){
   if(manager||kind){location.assign('/contests/');return}
   const serial=++routeSerial;openingSlug='';
   await switchTwelveView(async()=>{
     if(serial!==routeSerial)return;
     history.pushState({...(history.state||{}),contestRoute:true},'','/contests/');
     event=null;ready=false;adminData=false;loading=false;error='';message='';
     await tick();
   });
 }
 async function syncRouteFromLocation(){
   if(manager||kind||embedded)return;
   const slug=eventSlugFromPath(),current=event?String(event.slug||event.id):'';
   if((!slug&&!event)||(slug&&slug===current))return;
   const serial=++routeSerial;
   if(!slug){
     await switchTwelveView(async()=>{
       if(serial!==routeSerial)return;
       event=null;ready=false;adminData=false;loading=false;error='';message='';
       await tick();
     });
     return;
   }
   try{
     const data=await api(`events/${encodeURIComponent(slug)}`);
     if(serial!==routeSerial)return;
     await switchTwelveView(async()=>{
       if(serial!==routeSerial)return;
       event=data;ready=!!data.participating;adminData=false;loading=false;error='';
       await tick();
     });
   }catch(loadError){if(serial===routeSerial){event=null;loading=false;error=readableError(loadError)}}
 }
 async function bootstrap(){loading=true;error='';try{const b=await api('bootstrap');csrf=b.csrf;auth=b;const p=new URLSearchParams(location.search);if(manager){clubs=b.memberships.filter(m=>['manager','representative'].includes(m.role));club=p.get('club_id')||String(clubs[0]?.club_id||'');country=p.get('country')||clubs[0]?.country||'china';if(club)await loadList();const id=p.get('event');if(id)await load(id)}else{const slug=p.get('event')||location.pathname.split('/').filter(Boolean)[1];if(slug&&slug!=='index.html'){const wantAdmin=p.get('view')==='admin';if(wantAdmin&&!b.user_id)throw Error('请先登录后进入管理后台。');try{await load(slug,wantAdmin)}catch(e){if(wantAdmin&&e.code==='forbidden')e.message='当前账号没有此活动的管理权限。';throw e}}}}catch(e){error=readableError(e);featureDisabled=e.code==='feature_disabled'}finally{loading=false}}
 onMount(()=>{
   const saved=localStorage.getItem('contest-theme')||localStorage.getItem('themePreference');
   const initial=new URLSearchParams(location.search).get('theme');
   dark=embedded?initial==='dark':saved==='dark';applyTheme();bootstrap();
   const receive=e=>{if(!embedded||e.origin!==location.origin||e.source!==parent||e.data?.type!=='vnfest:contest:theme'||!['light','dark'].includes(e.data.theme))return;dark=e.data.theme==='dark';applyTheme()};
   window.addEventListener('message',receive);
   if(!manager)window.addEventListener('popstate',syncRouteFromLocation);
   if(embedded)parent.postMessage({type:'vnfest:contest:ready'},location.origin);
   return()=>{clearTimeout(notificationTimer);window.removeEventListener('message',receive);if(!manager)window.removeEventListener('popstate',syncRouteFromLocation)}
 });
 function newEvent(){event=null;listVisible=false;form={title:'',description:'',type:kind||'moe',rules:rules(kind||'moe'),deadline:datetime(Date.now()+3*864e5),round_seconds:86400};tab='basic';if(embedded)tick().then(()=>panelScroller?.scrollTo({top:0,behavior:'instant'}))}
 async function save(){const body={...form,deadline:Math.floor(new Date(form.deadline).getTime()/1000),club_id:Number(club),country,version:event?.version||0};event=await api(event?`events/${event.id}/settings`:'events',body);await loadList();notify('设置已保存')}
 async function mutate(actionName,extra={}){event=await api(`events/${event.id}/${actionName}`,{version:event.version,...extra});await loadList();chosen=[];preview=null;unitID=event.stages?.find(s=>s.id===event.current)?.units?.[0]?.id||'';loadValues();notify('操作已完成')}
 async function show(name){dialog=name;await tick();modalElement.showModal();if(name==='audit')operations=await api(`events/${event.id}/operations`);if(name==='code-list')codeList=await api(`events/${event.id}/codes`);if(name==='share'){qr=await QRCode.toDataURL(shareURL,{width:280,margin:2,errorCorrectionLevel:'M'})}}
 function close(){modalElement.close();dialog=''}

 async function changeNomination(operation,entry){
   const {id,current,version}=event;
   const send=v=>api(`events/${id}/${operation}`,{version:v,entry});
   try{await send(version)}
   catch(err){
     if(err.code!=='version_conflict')throw err;
     const latest=await api(`events/${id}`);
     if(event?.id!==id||adminData)return false;
     event=latest;
     if(latest.current!==current)throw Error('提名已结束');
     if(operation==='withdraw'&&!latest.my_nominations?.includes(entry.id))return true;
    if(operation==='nominations'){
      const already=latest.entries?.some(e=>latest.my_nominations?.includes(e.id)&&(entry.id?e.id===entry.id:entry.sources?.some(source=>e.sources?.some(existing=>existing.provider===source.provider&&existing.id===source.id))));
      if(already)return true;
    }
     await send(latest.version);
   }
   if(event?.id!==id||adminData)return true;
   await load(id);
   notify(operation==='withdraw'?'已从我的提名移除':'已保存到我的提名');
   return true;
 }
 async function nominate(x){
   if(manager){await mutate('entries',{entry:x});return true}
   return changeNomination('nominations',x);
 }
 function withdraw(entry){return changeNomination('withdraw',{id:entry.id})}
 async function participate(){await api(`events/${event.id}/participation`,{code});ready=true;await load(event.id);notify('可以参与当前活动')}
 function toggle(id){const v={...values};if(v[id])delete v[id];else{const max=['moe','medals'].includes(stage.kind)?1:stage.rules.max_select;if(Object.keys(v).length>=max){if(max===1){values={[id]:1};return}notify(`最多选择 ${max} 项`);return}v[id]=1}values=v}
 async function submit(payload){
   if(payload.stage_id!==event.current)throw Error('本轮已结束，请刷新状态。');
   const body={...payload,version:event.version,key:crypto.randomUUID()};
   try{await api(`events/${event.id}/ballot`,body,'PUT')}catch(e){if(e.code!=='version_conflict')throw e;const fresh=await api(`events/${event.id}`);if(fresh.current!==body.stage_id)throw Error('轮次已更新，请重新加载');const changed=fresh.stages.find(s=>s.id===body.stage_id)?.units.some(u=>{
     if(body.unit_id&&u.id!==body.unit_id)return false;
     const previous=event.stages.find(s=>s.id===body.stage_id)?.units.find(x=>x.id===u.id);
     return previous?.ballot?.version!==u.ballot?.version;
   });
   if(changed)throw Error('你的选票已在其他页面修改，请重新加载后确认。');
   body.version=fresh.version;await api(`events/${event.id}/ballot`,body,'PUT')}
   await load(event.id);notify('提交已确认');return true
 }
 async function enterAdmin(){if(manager)return true;if(!event)return false;if(adminData)return true;if(!canManageContest(auth,event)){error='当前账号没有管理此活动的管理权限。';return false}return await action(async()=>{const full=await api(`events/${encodeURIComponent(event.slug||event.id)}/manage`);event=full;adminData=true;return true})}
 async function leaveAdmin(){if(manager||!event||!adminData)return true;if(event.status==='draft')return true;return await action(async()=>{const pub=await api(`events/${encodeURIComponent(event.slug||event.id)}`);event=pub;ready=!!pub.participating;adminData=false;return true})}
 function updateEventFromAdmin(updated){event=updated;adminData=true}
 async function settle(){preview=await api(`events/${event.id}/preview`);await show('settle')}
 async function confirm(){await mutate('confirm',{reason,decisions});decisions={};close()}
 const entryName=id=>entries[id]?.title||'条目不可用';
 function move(list,index,delta){const next=[...list];const target=index+delta;if(target<0||target>=next.length)return next;[next[index],next[target]]=[next[target],next[index]];return next}
 const identityName=x=>({anonymous:'直接匿名',code:'参与码',account:'平台账号'}[x]||x);
 const sourceName=x=>x.startsWith('bangumi')?'Bangumi':'VNDB';
 const sourceStatus=x=>({ok:'可用',empty:'无结果',rate_limited:'请求较多',timeout:'请求超时',parse_error:'响应格式异常',upstream_error:'暂时不可用'}[x]||'暂时不可用');
 const displayScore=s=>unit?.score_mode?(s.count?s.total/s.count:0).toFixed(2)+' 分':s.total+' 票';
</script>

<div class="contest-refined" class:embedded={embedded} class:twelve-app={twelve} style={template?templateCssVariables(template):''} bind:this={host}>
 {#if !embedded && (manager || (event?.type==="moe"&&!twelve))}
  <ContestHeader
   title={manager?(mode==='workspace'?(kind==='moe'?'萌战工作区':'十二器工作区'):'赛事活动'):event?.title||'赛事活动'}
   {auth}
   parentHref={manager?'/admin/club_manager.html?tab=vote_projects':''}
   parentLabel={manager?'赛事活动':''}
   showAccount={false}
   showMap={!manager}
   showTheme={true}
   forceLight={false}
   {dark}
   onToggleTheme={theme}
  >
   {#if manager&&event}<Button label="分享" variant="outlined" onclick={()=>action(()=>show('share'))}/>{/if}
  </ContestHeader>
 {/if}
 {#if error}<div class="banner error" role="alert"><span>{error}</span><div class="inline">{#if !auth?.user_id&&error.includes('登录')}<button onclick={()=>location.assign('/login.html?redirect='+encodeURIComponent(location.pathname+location.search))}>前往登录</button>{/if}{#if !manager&&!event}<button onclick={()=>location.assign('/contests/')}>返回赛事大厅</button>{/if}<button onclick={()=>action(async()=>{if(event)await load(event.id);else await bootstrap()})}>重新加载</button></div></div>{/if}
 {#if loading}<div class="empty" role="status"><img src={DEFAULT_EMBLEM} alt=""/><p>正在加载</p></div>
 {:else if featureDisabled}<div class="empty"><h1>赛事功能尚未启用</h1></div>{:else if manager&&!auth?.user_id}<div class="empty"><h1>请先登录</h1><a class="text-link" href={'/login.html?redirect='+encodeURIComponent(location.pathname+location.search)}>前往登录</a></div>
 {:else if manager}
 <div class="clubbar"><label>同好会 {#if auth.role==='super_admin'}<input aria-label="同好会编号" type="number" min="1" bind:value={club} onchange={()=>action(async()=>{event=null;listVisible=true;await loadList()})}/><select aria-label="地区" bind:value={country} onchange={()=>action(loadList)}><option value="china">中国</option><option value="japan">日本</option></select>{:else}<select aria-label="同好会" bind:value={club} onchange={()=>action(async()=>{country=clubs.find(c=>String(c.club_id)===String(club))?.country||'china';event=null;listVisible=true;await loadList()})}><option value="">选择同好会</option>{#each clubs as c}<option value={String(c.club_id)}>{c.club_name||c.club_id} · {regionName(c.country)}</option>{/each}</select>{/if}</label></div>
 {#if !club}<div class="empty"><img src={DEFAULT_EMBLEM} alt=""/><p>请选择有管理权限的同好会</p></div>{:else}
 <div class="manager-layout" class:list-view={listVisible}>
  <aside class="event-list"><div class="event-list-scroll"><div class="list-head"><h2>活动</h2><Button label="创建" variant="tonal" onclick={newEvent}/></div>{#each events as x}<button class:active={event?.id===x.id} class="event-item" data-event-id={x.id} onclick={()=>action(()=>load(x.id))}><strong>{x.title}</strong><small>{x.type==='moe'?'萌战':'十二器'} · {labels[x.status]}</small></button>{/each}{#if events.length===0}<p class="muted">暂无活动</p>{/if}</div></aside>
  <main class="editor" bind:this={editorElement}><button class="mobile-back" onclick={()=>listVisible=true}>← 活动列表</button>
   <div class="section-head manager-heading"><div><p class="eyebrow">{twelve?'十二器 · ':'萌战 · '}{event?labels[event.status]:'新活动'}</p><h1>{event?.title||'创建活动'}</h1></div>{#if !embedded}<img class="manager-chibi" src={DEFAULT_EMBLEM} alt=""/>{/if}<div class="inline wrap">{#if embedded&&event}<Button label="分享" variant="outlined" onclick={()=>action(()=>show('share'))}/>{/if}{#if event}<a class="text-link" target="_top" href={'/admin/contests/'+event.type+'.html?club_id='+club+'&country='+country+'&event='+event.id}>同好会工作区 ↗</a>{/if}</div></div>
   {#if stage}<div class="stage-banner"><strong>{stageName(stage,event.stages)}</strong><span>{labels[stage.status]} · 提醒 {new Date(stage.deadline*1000).toLocaleString('zh-CN')}</span></div>{/if}
   <SmoothTabs items={sections} value={tab} onchange={chapter} label="活动配置" prefix="manage" panelId={embedded?'':'manage-panel'} panelPrefix={embedded?'manage-section-':''} className="tabs integrated-tabs"/>
   <div class="integrated-panels" bind:this={panelScroller}>
   {#each (embedded?sections:sections.filter(section=>section.id===tab)) as section (section.id)}<section class="manager-panel" class:panel-enter={!embedded} id={embedded?'manage-section-'+section.id:'manage-panel'} data-manage-section={section.id} hidden={embedded&&section.id!==tab} role="tabpanel" aria-labelledby={'manage-'+section.id} use:contestMotion={{enabled:!embedded,key:section.id}}>
   {#if ['basic','rules','schedule'].includes(section.id)}<fieldset disabled={busy||contestRulesLocked(event)}><div class="fields">
    {#if section.id==='basic'}<label class="full">活动名称<input maxlength="80" bind:value={form.title}/></label><label>类型<select value={form.type} disabled={!!event||!!kind} onchange={e=>changeType(e.currentTarget.value)}><option value="moe">萌战 · 角色</option><option value="twelve">十二器 · 作品</option></select></label><label class="full">简短说明<textarea maxlength="2000" bind:value={form.description}></textarea></label>{/if}
    {#if section.id==='rules'}<label>参与方式<select bind:value={form.rules.identity} onchange={()=>{if(form.rules.identity!=='account')form.rules.members_only=false}}><option value="anonymous">直接匿名</option><option value="code">参与码</option><option value="account">平台账号登录</option></select></label><label>正式入选人数<input type="number" min={form.type==='moe'?4:12} max="128" bind:value={form.rules.count}/></label><label>海选最多选择<input type="number" min="1" max="128" bind:value={form.rules.max_select}/></label><label>每人提名上限<input type="number" min="1" max="100" bind:value={form.rules.nomination_limit}/></label><label>结果公开<select bind:value={form.rules.visibility}><option value="round_end">每轮结束后</option><option value="realtime">实时公开</option></select></label>{#if form.type==='twelve'}<label>正式计票方式<select bind:value={form.rules.mode}><option value="votes">限选多选</option><option value="score">1–10 整数评分</option></select></label>{/if}{#if form.rules.identity==='account'}<label class="check"><input type="checkbox" bind:checked={form.rules.members_only}/>仅本同好会成员</label>{/if}<p class="hint full">{form.rules.identity==='anonymous'?'按浏览器身份防重；更换设备或清除数据可能重复参与。':form.rules.identity==='code'?'成员凭参与码加入活动。':'成员登录账号后参与。'} 进入海选后核心规则锁定。</p>{/if}
    {#if section.id==='schedule'}<label>提名提醒时间<input type="datetime-local" bind:value={form.deadline}/></label><label>后续每轮提醒时长（秒）<input type="number" min="60" max="7776000" bind:value={form.round_seconds}/></label><p class="hint full">时间仅用于提醒，不会自动停止提交或锁定阶段。管理员可随时手动截止并结算，确认后开启下一阶段。提名在发布时立即开放。</p>{/if}
   </div></fieldset>{#if !embedded}<div class="actionbar"><span>{contestRulesLocked(event)?'核心规则已锁定':''}</span><Button label="保存设置" disabled={busy||contestRulesLocked(event)} onclick={()=>action(save)}/></div>{/if}
   {:else if section.id==='entries'}
    {#if event}<div class="inline wrap"><Button label="搜索并补充" variant="tonal" onclick={()=>show('search')}/><Button label="手动补充" variant="outlined" onclick={()=>show('manual')}/><Button label="合并选中项" variant="text" disabled={chosen.length<2||busy} onclick={()=>show('merge')}/><Button label="排除选中项" variant="text" disabled={!chosen.length||busy} onclick={()=>show('exclude')}/></div><EntryPager items={event.entries} selected={chosen} selectable={true} manager={true} bind:visible={managerPageEntries} label={event.type==='moe'?'角色':'作品'}/><div class="entries">{#each managerPageEntries as x (x.id)}<div class="entry-row" class:excluded={x.status==='excluded'}><input type="checkbox" aria-label={'选择'+x.title} checked={chosen.includes(x.id)} onchange={()=>chosen=chosen.includes(x.id)?chosen.filter(id=>id!==x.id):[...chosen,x.id]} value={x.id}/><EntryImage entry={x} variant="list-thumb"/><span><strong>{x.title}</strong><small>{x.sources.map(s=>sourceName(s.provider)).join(' / ')||'管理员补充'} · {x.status==='active'?'已收录':'已排除'}{event.entries.some(v=>v.id!==x.id&&v.title===x.title)?' · 可能重复':''}</small></span><Button label="编辑" variant="text" disabled={busy} onclick={()=>{editEntry=x;manualTitle=x.title;show('edit')}}/></div>{/each}</div>{:else}<p>请先保存活动设置。</p>{/if}
   {:else if section.id==='round'}
    {#if stage}<div class="inline wrap">{#if stage.status==='ready'}<Button label="开启本轮" disabled={busy} onclick={()=>show('open')}/>{/if}<Button label="手动截止并结算" disabled={busy||stage.status!=='open'||event.status!=='active'} onclick={()=>action(settle)}/><Button label={event.status==='paused'?'恢复':'暂停'} variant="outlined" disabled={busy||event.status==='completed'} onclick={()=>show(event.status==='paused'?'resume':'pause')}/><Button label="调整提醒" variant="text" disabled={busy||event.status==='completed'} onclick={()=>{expiry=datetime(stage.deadline*1000);show('deadline')}}/>{#if stage.kind==='runoff'&&['open','tie'].includes(stage.status)}<Button label="平票裁定" variant="text" onclick={()=>{decisions=Object.fromEntries(stage.units.map(u=>[u.id,[...u.entries]]));show('adjudicate')}}/>{/if}<Button label="操作记录" variant="text" onclick={()=>action(()=>show('audit'))}/></div>
     <div class="units">{#each stage.units||[] as u}<Card variant="outlined" radius="l"><h3>{unitName(stage,u,event.stages)}</h3><p class="hint">{u.entries.length} 项 · 晋级 {u.take} 项</p>{#each u.entries as id}<div class="row"><span>{entryName(id)}</span><small>{u.results?.find(x=>x.entry===id)?.position||''}</small></div>{/each}<Button label="调整顺序" variant="text" disabled={busy||stage.status!=='ready'} onclick={()=>{ordered=stage.units.flatMap(g=>g.entries);show('reorder')}}/></Card>{/each}</div>
    {:else}<p>发布活动后显示当前阶段。</p>{/if}
   {:else if section.id==='publish'}
    {#if event}<Card variant="outlined" radius="l"><h3>发布检查</h3><dl><dt>参与方式</dt><dd>{identityName(event.rules.identity)}</dd><dt>正式人数</dt><dd>{event.rules.count}</dd><dt>活动流程</dt><dd>提名 → 海选 → {contestFlow(event)}</dd></dl><div class="inline wrap"><a class="text-link" href={shareURL} target="_blank" rel="noreferrer">预览参与页 ↗</a><Button label="发布并开启提名" disabled={busy||event.status!=='draft'} onclick={()=>show('publish')}/></div></Card>{#if event.rules.identity==='code'}<Card variant="outlined" radius="l"><div class="section-head"><h3>参与码</h3><Button label="管理参与码" variant="text" onclick={()=>action(()=>show('code-list'))}/></div><div class="fields"><label>数量<input type="number" min="1" max="100" bind:value={codeCount}/></label><label>有效期<input type="datetime-local" bind:value={expiry}/></label></div><Button label="生成参与码" onclick={()=>action(async()=>{codes=await api(`events/${event.id}/codes`,{version:event.version,count:codeCount,deadline:Math.floor(new Date(expiry).getTime()/1000)});await show('codes')})}/></Card>{/if}{:else}<p>请先保存活动设置。</p>{/if}
   {/if}
   </section>{/each}
   </div>
   {#if embedded}<div class="actionbar integrated-save"><span>{contestRulesLocked(event)?'核心规则已锁定':''}</span><Button label="保存设置" disabled={busy||contestRulesLocked(event)} onclick={()=>action(save)}/></div>{/if}
  </main>
 </div>{/if}
 {:else if !event}
 <Hall {auth} {api} onopen={openEvent} opening={openingSlug}/>
 {:else}
 <Participation {event} {auth} ready={ready || (twelve && (event.rules.identity==='anonymous'||(event.rules.identity==='account'&&!!auth?.user_id)))} onWithdraw={x=>action(()=>withdraw(x))} {busy} bind:code {api} onEnterAdmin={enterAdmin} onLeaveAdmin={leaveAdmin} onLeave={leaveEvent} onUpdatedEvent={updateEventFromAdmin} onNominate={x=>action(()=>nominate(x))} onParticipate={()=>action(participate)} onVote={payload=>action(()=>submit(payload))} onRefresh={()=>action(()=>load(event.id))} onNotice={notify}/>
 {/if}
 <dialog bind:this={modalElement} onclose={event=>{if(event.target===modalElement)dialog=''}}><div class="dialog-head"><h2>{{share:'活动分享',settle:'手动截止与结算预览',open:'开启本轮',publish:'发布活动',edit:'编辑条目',manual:'手动补充',search:'搜索并补充',merge:'合并条目',exclude:'排除条目',pause:'暂停活动',resume:'恢复活动',deadline:'调整提醒时间',reorder:'调整顺序',adjudicate:'平票裁定','code-list':'参与码管理',codes:'参与码',audit:'操作记录'}[dialog]||''}</h2><button class="icon" aria-label="关闭" onclick={close}>×</button></div>
 {#if dialog==='share'}<p>链接和二维码只包含公共参与入口。</p><img class="qr" src={qr} alt="活动参与二维码"/><label>活动链接<input readonly value={shareURL}/></label><Button label="复制链接" onclick={()=>action(async()=>{await navigator.clipboard.writeText(shareURL);notify('链接已复制')})}/>
 {:else if dialog==='open'}<p>请核对名单与分组。开启后锁定对阵，开始接收本轮选票。</p><Button label="确认开启" disabled={busy} onclick={()=>action(async()=>{await mutate('open');close()})}/>
 {:else if dialog==='publish'}<p>发布后立即开放提名；进入海选前仍可继续调整配置，进入海选后规则锁定。</p><Button label="发布并开启提名" disabled={busy} onclick={()=>action(async()=>{await mutate('publish');close()})}/>
 {:else if dialog==='search'}<CatalogBrowser type={event?.type==='moe'?'character':'work'} entries={event?.entries||[]} canNominate={event?.status==='draft'||stage?.kind==='nomination'} writable={event?.status==='draft'||stage?.kind==='nomination'} {busy} manager={true} onnominate={x=>action(()=>nominate(x))}/>
 {:else if dialog==='edit'}<label>条目名称<input maxlength="160" bind:value={manualTitle}/></label><Button label="保存调整" disabled={busy||!manualTitle.trim()} onclick={()=>action(async()=>{await mutate('entries',{entry:{id:editEntry.id,title:manualTitle,work:editEntry.work}});close()})}/>
 {:else if dialog==='manual'}<label>条目名称<input maxlength="160" bind:value={manualTitle}/></label><Button label="补充条目" disabled={busy||!manualTitle.trim()} onclick={()=>action(async()=>{await mutate('entries',{entry:{title:manualTitle,sources:[]}});manualTitle='';close()})}/>
 {:else if dialog==='merge'||dialog==='exclude'}<p>{dialog==='merge'?'保留第一个选中条目，并合并来源关联。':'排除后不进入海选，来源和操作记录保留。'}</p><Button label="确认" disabled={busy} onclick={()=>action(async()=>{await mutate('entries',{ids:chosen,merge:dialog==='merge'});close()})}/>
 {:else if dialog==='settle'}<p>预览不会推进阶段。确认后公布本轮结果并生成下一阶段。</p>{#each preview?.ties||[] as t}<div class="banner">平票：{t.entries.map(entryName).join(' / ')} · 需确定 {t.need} 项</div>{/each}{#each Object.entries(preview?.rankings||{}) as [id,ranking]}<h3>{unitName(stage,stage.units.find(u=>u.id===id),event.stages)}</h3>{#each ranking as x}<div class="row"><span>{x.position}. {entryName(x.entry)}</span><span>{x.total} / {x.count}</span></div>{/each}{/each}<Button label={preview?.ties?.length?'确认并开启加赛':'确认生效并推进'} disabled={busy} onclick={()=>action(confirm)}/>
 {:else if dialog==='adjudicate'}<p>仅在加赛仍平票时裁定。调整下列条目的完整名次。</p>{#each stage?.units||[] as u}<h3>{unitName(stage,u,event.stages)}</h3>{#each decisions[u.id]||[] as id,i}<div class="row"><span>{i+1}. {entryName(id)}</span><div class="inline"><button class="icon" aria-label={entryName(id)+'上移'} disabled={i===0} onclick={()=>decisions={...decisions,[u.id]:move(decisions[u.id],i,-1)}}>↑</button><button class="icon" aria-label={entryName(id)+'下移'} disabled={i===decisions[u.id].length-1} onclick={()=>decisions={...decisions,[u.id]:move(decisions[u.id],i,1)}}>↓</button></div></div>{/each}{/each}<Button label="确认裁定" disabled={busy} onclick={()=>action(confirm)}/>
 {:else if ['pause','resume','deadline','reorder'].includes(dialog)}
  {#if dialog==='deadline'}<label>提醒时间<input type="datetime-local" bind:value={expiry}/></label><p class="hint">提醒时间不会自动截止或锁定阶段，管理员仍需手动截止并结算。</p>{/if}{#if dialog==='reorder'}<p class="hint">按下列顺序依次分配到当前分组或对阵，开启后锁定。</p>{#each ordered as id,i}<div class="row"><span>{i+1}. {entryName(id)}</span><div class="inline"><button class="icon" aria-label={entryName(id)+'上移'} disabled={i===0} onclick={()=>ordered=move(ordered,i,-1)}>↑</button><button class="icon" aria-label={entryName(id)+'下移'} disabled={i===ordered.length-1} onclick={()=>ordered=move(ordered,i,1)}>↓</button></div></div>{/each}{/if}<Button label="确认调整" disabled={busy} onclick={()=>action(async()=>{await mutate(dialog,{reason,deadline:Math.floor(new Date(expiry).getTime()/1000),ids:ordered});reason='';close()})}/>
 {:else if dialog==='codes'}<p>完整参与码仅显示一次，请保存。不要将参与码写入公共分享链接。</p>{#each codes as c}<div class="code-row"><code>{c.code}</code><Button label="撤销" variant="text" disabled={busy} onclick={()=>action(async()=>{await api(`events/${event.id}/codes`,{version:event.version,code:c.id});codes=codes.filter(x=>x.id!==c.id);notify('已撤销')})}/></div>{/each}
 {:else if dialog==='code-list'}{#each codeList as c,i}<div class="code-row"><span>参与码 {i+1}<small>{c.revoked?'已撤销':c.bound?'已绑定':'未使用'} · {new Date(c.expires_at*1000).toLocaleString('zh-CN')} 到期</small></span><Button label="撤销" variant="text" disabled={busy||c.revoked} onclick={()=>action(async()=>{await api(`events/${event.id}/codes`,{version:event.version,code:c.id});codeList=await api(`events/${event.id}/codes`);notify('已撤销')})}/></div>{/each}
 {:else if dialog==='audit'}{#each operations as op}<div class="audit-row"><strong>{{create:'创建活动',settings:'调整设置',publish:'发布活动',entries:'调整名单',confirm:'确认结算',open:'开启本轮',reorder:'调整顺序',pause:'暂停',resume:'恢复',deadline:'调整提醒',codes_generate:'生成参与码',codes_revoke:'撤销参与码'}[op.action]||'活动调整'} · 第 {op.version} 次更新</strong><p>{op.reason||'—'}</p><small>管理操作 · {new Date(op.at*1000).toLocaleString('zh-CN')}</small></div>{/each}{/if}
 </dialog>
 {#if message}<div class="snackbar" role="status">{message}</div>{/if}
</div>
