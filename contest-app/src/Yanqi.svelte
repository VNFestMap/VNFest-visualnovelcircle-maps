<script>
 import ContestHeader from './components/ContestHeader.svelte';
 import {onMount,tick} from 'svelte';
 import NominationWorkspace from './components/NominationWorkspace.svelte';
 import SmoothTabs from './components/SmoothTabs.svelte';
 import WorkInfo from './components/WorkInfo.svelte';
 import {phaseFor} from './presentation.js';
 import {canManageContest} from './admin/adminModel.js';
 import {resolveContestTemplate,templateCssVariables} from './contest-template.js';
 import './styles/yanqi.css';
 import './styles/nomination.css';
 let {event,auth,memberRequired,ready,busy,code=$bindable(''),onNominate,onWithdraw,onParticipate,onRefresh,view,currentPhase,current,navigate,onLeave,writable,selectedStage,template:templateProp=null,children}=$props();
 const template=$derived(templateProp||resolveContestTemplate(event));
 const character=$derived(event.type==='moe');
 const subject=$derived(character?'角色':'作品');
 const measure=$derived(character?'名':'部');
 const direct=$derived(event.rules.module==='direct');
 const minimum=$derived(Math.min(3,event.rules.nomination_limit));
 const steps=$derived([
  {id:'nomination',label:'提名',desc:'搜索'+subject+'，整理你的提名名单。'},
  {id:'qualify',label:'海选',desc:character?`分组票选，选出 ${event.rules.count} 名角色。`:direct?'按各组得票选出十二部作品。':event.rules.pools?`${event.rules.pools} 组共选出 ${event.rules.count} 部作品进入正式投票。`:'从候选作品中选出你支持的作品。'},
  {id:'voting',label:'正式投票',desc:character?'每场二选一，排位投票补全前十二名。':event.rules.module==='tier'?'四组分别排序，按总分选出前十二。':'完成分组投票与十二强决选。'}
 ]);
 let phases=$derived([{id:'overview',label:'活动中控'},...steps.filter(x=>x.id!=='voting'||event.rules.module!=='direct'),{id:'results',label:direct?'入选作品':'最终排名'}]);
 let platformPhases=$derived(phases.filter(p=>p.id!=='overview'));
 let platformView=$derived(platformPhases.some(p=>p.id===view));
 let active=$derived(phases.find(x=>x.id===currentPhase));
 let pool=$derived(event.entries.filter(x=>x.status==='active'));
 let canManage=$derived(canManageContest(auth,event));
 let poolFilter=$state(''),poolLimit=$state(60),wall=$state(0),paused=$state(false);
 let nominationTab=$state('form');
 const nominationTabs=$derived([{id:'form',label:subject+'提名'},{id:'pool',label:'实时提名池'}]);
 let navRoot,navReady=$state(false),navMark=$state({x:0,y:0,w:0,h:0}),navReadyFrame=0;
 let filteredPool=$derived(pool.filter(x=>(x.title+' '+(x.original||'')).toLowerCase().includes(poolFilter.trim().toLowerCase())));
 let navSignature=$derived(phases.map(p=>p.id+':'+status(p.id)).join('|')+'|'+(view||'')+'|'+(canManage?1:0));
 let wallIndex=$derived(wall%Math.max(1,template.heroImages.length));
 function phaseArt(step){
  const stageArt=template.stageArt||{};
  const configured=step.id==='voting'?(stageArt.voting||stageArt.final):stageArt[step.id];
  return configured||template.chibi||'';
 }
 function status(id){
  if(id==='results')return event.status==='completed'?'已公布':'未公布';
  const phase=event.stages.find(s=>phaseFor(s,event.stages)===id);
  if(!phase)return '未开放';
  if(current?.status==='tie' && id===currentPhase)return '待裁定';
  if(id!==currentPhase)return '已结束';
  if(event.status==='paused')return '已暂停';
  return current?.status==='ready'?'待开启':current?.status==='open'?'进行中':'已结束';
 }
 function openPlatform(){
  if(platformView){
   window.scrollTo({top:0,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
   return;
  }
  const target=event.status==='draft'||!current
   ? platformPhases[0]?.id||'nomination'
   : platformPhases.some(p=>p.id===currentPhase)?currentPhase:platformPhases[0]?.id||'nomination';
  navigate(target);
 }
 function measureNav(scroll=false){
  if(!navRoot)return;
  const selected=navRoot.querySelector('[aria-current="page"]');
  if(!selected)return;
  navMark={x:selected.offsetLeft,y:selected.offsetTop,w:selected.offsetWidth,h:selected.offsetHeight};
  const horizontal=matchMedia('(max-width: 820px)').matches;
  if(scroll&&horizontal&&(selected.offsetLeft<navRoot.scrollLeft||selected.offsetLeft+selected.offsetWidth>navRoot.scrollLeft+navRoot.clientWidth)){
   const behavior=matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth';
   navRoot.scrollTo({left:Math.max(0,selected.offsetLeft-(navRoot.clientWidth-selected.offsetWidth)/2),behavior});
  }
  if(!navReady&&!navReadyFrame)navReadyFrame=requestAnimationFrame(()=>{navReady=true;navReadyFrame=0});
 }
 $effect(()=>{navSignature;tick().then(()=>measureNav(true))});
 onMount(()=>{
  paused=matchMedia('(prefers-reduced-motion: reduce)').matches;
  const observer=new ResizeObserver(()=>measureNav(false));
  if(navRoot)observer.observe(navRoot);
  const narrow=matchMedia('(max-width: 820px)');
  const resize=()=>measureNav(true);
  narrow.addEventListener('change',resize);window.addEventListener('resize',resize,{passive:true});
  const t=setInterval(()=>{if(!paused&&!document.hidden&&view==='overview')wall=(wall+1)%Math.max(1,template.heroImages.length)},10000);
  tick().then(()=>measureNav(false));
  return ()=>{clearInterval(t);if(navReadyFrame)cancelAnimationFrame(navReadyFrame);observer.disconnect();narrow.removeEventListener('change',resize);window.removeEventListener('resize',resize)};
 });
</script>
<svelte:head><title>{event.title} · {event.club_name}</title></svelte:head>
<ContestHeader title={event.title} {auth} onPrimary={onLeave} showAccount={false} showMap/>
<div class="yq" style={templateCssVariables(template)}>
 {#if platformView}
  <nav class="yq-stage-ribbon" aria-label="活动平台阶段">
   <div class="yq-stage-flow">
    {#each platformPhases as p,i}
     <button
      type="button"
      class:is-past={status(p.id)==='已结束'}
      aria-current={p.id===view?'page':undefined}
      onclick={()=>navigate(p.id)}
     >
      <strong>{p.label}</strong>
      <small>{status(p.id)}</small>
     </button>
    {/each}
   </div>
  </nav>
 {/if}
 <div class="yq-frame">
  <nav aria-label="活动导航" bind:this={navRoot} class:is-ready={navReady}>
   <span class="yq-nav-indicator" aria-hidden="true" style={`--nav-x:${navMark.x}px;--nav-y:${navMark.y}px;--nav-w:${navMark.w}px;--nav-h:${navMark.h}px`}></span>
   {#each phases as p}
    <button aria-current={p.id===view?'page':undefined} class:is-past={status(p.id)==='已结束'} onclick={()=>navigate(p.id)}>{p.label}{#if p.id!=='overview' && status(p.id)!=='进行中'}<small>{status(p.id)}</small>{/if}</button>
   {/each}
   {#if canManage}<button class="yq-admin-link" aria-current={view==='admin'?'page':undefined} onclick={()=>navigate('admin')}>管理后台</button>{/if}
  </nav>
  <main>
   {#key view}
   <div class="yq-page">
   {#if view==='overview'}
    <div class="yq-hero">
     {#each template.heroImages as src,i}<img class:visible={i===wallIndex} src={src} alt=""/>{/each}
     <div><small>{event.club_name?.replace(/^同好会 #\d+$/, '主办同好会')}</small><h1>活动中控</h1>
     <p>{event.status==='draft'?'活动筹备中':(current?.kind==='runoff' && event.status!=='completed'?'平票加赛':active?.label||'活动')+' · '+status(currentPhase)}</p>
     {#if event.description}<p class="hero-description">{event.description}</p>{/if}
     {#if event.status==='draft'}
      {#if canManage}<button class="yq-primary" onclick={()=>navigate('admin')}>继续配置　↗</button>{/if}
     {:else}
      <button class="yq-primary" onclick={()=>navigate(currentPhase)}>{event.status==='completed'?'查看':'前往'}{current?.kind==='runoff' && event.status!=='completed'?'平票加赛':active?.label||'当前阶段'}　↗</button>
     {/if}</div>
     {#if template.heroImages.length>1}<button class="yq-pause" onclick={()=>paused=!paused}>{paused?'继续轮换':'暂停轮换'}</button>{/if}
    </div>
    <h2>活动流程</h2>
    <div class="yq-phases">{#each steps.filter(s=>phases.includes(s)) as s,i}
     {@const art=phaseArt(s)}
     <button class:live={event.status==='active' && s.id===currentPhase} class="motion-card" style={`--i:${i}`} onclick={()=>navigate(s.id)}>
      <span class="phase-art" class:has-art={Boolean(art)}>
       {#if art}<img src={art} alt="" onerror={(event)=>event.currentTarget.closest('.phase-art')?.classList.add('is-broken')}/>{/if}
       <span class="phase-mark" aria-hidden="true"><i>{String(i+1).padStart(2,'0')}</i></span>
      </span>
      <small>{status(s.id)}</small><b>{s.label}</b><p>{s.desc}</p><span>查看阶段　↗</span>
     </button>
    {/each}</div>
   {:else if view==='admin'}
    {@render children()}
   {:else if view==='nomination' && selectedStage}
    <header class="nomination-heading">
     <button type="button" class="back-link" onclick={()=>navigate('overview')}><span aria-hidden="true">←</span> 活动中控</button>
     <div class="nomination-title">
      <h1>{subject}提名</h1>
      <span class="stage-state active">{status(view)}</span>
     </div>
     <p>每人最多提名 {event.rules.nomination_limit} {measure}{subject}，选满 {minimum} {measure}可导出海报。</p>
     {#if selectedStage.deadline}<small>提醒时间：{new Date(selectedStage.deadline*1000).toLocaleString('zh-CN',{month:'long',day:'numeric',hour:'2-digit',minute:'2-digit'})} · 不会自动截止</small>{/if}
    </header>
    <SmoothTabs
     items={nominationTabs}
     value={nominationTab}
     onchange={id=>nominationTab=id}
     label="提名内容"
     prefix="nomination-tab"
     panelPrefix="nomination-panel-"
     className="nomination-tabs"
    />
    <div class="nomination-panels" data-active-tab={nominationTab}>
     <div id="nomination-panel-form" class="nomination-panel nomination-form-panel" role="tabpanel" aria-labelledby="nomination-tab-form" hidden={nominationTab!=='form'}>
      {#if memberRequired}<p>仅本同好会成员可参与提名。</p>{/if}
      {#if !ready}
       <div class="yq-join">
        {#if event.rules.identity==='account'&&!auth?.user_id}
         <a class="yq-primary" href={'/login.html?redirect='+encodeURIComponent(location.pathname+location.search)}>登录后查看我的提名</a>
        {:else if event.rules.identity==='code'}
         <form onsubmit={e=>{e.preventDefault();onParticipate()}}><input aria-label="参与码" placeholder="输入参与码" bind:value={code}/><button class="yq-primary" disabled={busy||!code.trim()}>验证参与码</button></form>
        {/if}
       </div>
      {/if}
      {#if writable&&ready}
       <NominationWorkspace {character}
        entries={event.entries}
        mineIDs={event.my_nominations||[]}
        limit={event.rules.nomination_limit}
        {minimum}
        canNominate={ready}
        {writable}
        {ready}
        {busy}
        identity={event.rules.identity}
        accountName={auth?.nickname||''}
        {template}
        eventTitle={event.title}
        onnominate={onNominate}
        onwithdraw={onWithdraw}
       />
      {:else if selectedStage.status==='settled'}
       <p class="nomination-closed">本阶段已结束，提名名单已锁定。</p>
      {:else if event.status==='paused'}
       <p class="nomination-closed">活动已暂停，恢复后可继续提名。</p>
      {:else if ready && !memberRequired}
       <p class="nomination-closed">当前阶段已结束，名单已锁定。</p>
      {/if}
     </div>
     <div id="nomination-panel-pool" class="nomination-panel nomination-pool-panel" role="tabpanel" aria-labelledby="nomination-tab-pool" hidden={nominationTab!=='pool'}>
      <section class="live-pool" aria-labelledby="live-pool-title">
       <div class="pool-head">
        <h2 id="live-pool-title">实时提名池</h2>
        <p>已有 <strong>{pool.length}</strong> {measure}{subject}被提名</p>
       </div>
       <div class="pool-tools">
        <input type="search" bind:value={poolFilter} placeholder="搜索提名池" aria-label="搜索提名池"/>
        <button type="button" class="button outline" onclick={onRefresh} disabled={busy}>刷新 ↻</button>
       </div>
       {#if filteredPool.length}
        <div class="yq-pool work-grid">
         {#each filteredPool.slice(0,poolLimit) as x,i (x.id)}
          <div class="yq-item work-tile motion-list-item" style={`--i:${Math.min(i,8)}`}><WorkInfo entry={x}/></div>
         {/each}
        </div>
       {:else}
        <p class="pool-empty">{pool.length?'没有匹配的条目':'还没有提名。'}</p>
       {/if}
       {#if filteredPool.length>poolLimit}<div class="catalog-more"><button type="button" class="button outline" onclick={()=>poolLimit+=60}>加载更多</button></div>{/if}
      </section>
     </div>
    </div>
   {:else if !selectedStage && view!=='results'}
    <h1>{phases.find(s=>s.id===view)?.label}</h1><p>本阶段暂未开放。</p>
   {:else}
    {@render children()}
   {/if}
   </div>
   {/key}
  </main>
 </div>
 <nav class="yq-bottom-dock" aria-label="活动主要入口">
  <button type="button" aria-current={view==='overview'?'page':undefined} onclick={()=>navigate('overview')}>
   <span class="yq-dock-icon" aria-hidden="true">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="4" y="4" width="6" height="6" rx="1.4"/><rect x="14" y="4" width="6" height="6" rx="1.4"/><rect x="4" y="14" width="6" height="6" rx="1.4"/><path d="M14 17h6M17 14v6"/></svg>
   </span>
   <span>活动中控</span>
  </button>
  <button type="button" aria-current={platformView?'page':undefined} onclick={openPlatform}>
   <span class="yq-dock-icon" aria-hidden="true">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 20V4M6 5h12l-2.5 4.5L18 14H6"/></svg>
   </span>
   <span>活动平台</span>
  </button>
  {#if canManage}
   <button type="button" aria-current={view==='admin'?'page':undefined} onclick={()=>navigate('admin')}>
    <span class="yq-dock-icon" aria-hidden="true">
     <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 6h8M16 6h4M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="14" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/></svg>
    </span>
    <span>管理后台</span>
   </button>
  {/if}
 </nav>
</div>

