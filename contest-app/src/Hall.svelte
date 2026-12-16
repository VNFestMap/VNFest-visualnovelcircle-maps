<script>
 import {onMount} from 'svelte';
 import ContestHeader from './components/ContestHeader.svelte';
 import {statusText} from './presentation.js';
 import {SHARED_HERO_IMAGES} from './contest-template.js';

 let {auth,api,onopen=null,opening=''}=$props();
 let query=$state(''),status=$state('');
 let wall=$state(0),paused=$state(false);
 const images=SHARED_HERO_IMAGES.map(src=>({src,focus:'50% 50%'}));
 const phases={nomination:'提名',qualify:'海选',groups:'分组投票',final:'正式投票',moe:'淘汰赛',medals:'决赛',runoff:'加赛'};
 const club=x=>x.club_name?.replace(/^同好会 #\d+$/,'主办同好会')||'主办同好会';
 const reminderTime=t=>new Date(t*1000).toLocaleString('zh-CN',{month:'long',day:'numeric',hour:'2-digit',minute:'2-digit'});
 function phase(x){
  if(x.status!=='active'||!phases[x.phase])return statusText(x.status);
  const name=phases[x.phase];
  if(x.phase_status==='ready')return name+'待开启';
  if(x.phase_status==='open')return name+'中';
  return name+' · '+statusText(x.phase_status);
 }
 function isLive(x){return x.status==='active'&&x.phase_status==='open'}

 let rows=$state([]),publicType=$state(''),page=$state(1),more=$state(false),listVersion=$state(0);
 let listLoading=$state(true),listError=$state(false);
 let timer,request=0;

 async function fetchList(){
  clearTimeout(timer);
  const id=++request;
  listLoading=true;
  listError=false;
  try{
   const result=await api('events?'+new URLSearchParams({page:String(page),type:publicType,status,q:query.trim()}));
   if(id===request){rows=result.items;more=result.more;listVersion+=1}
  }catch{if(id===request)listError=true}
  finally{if(id===request)listLoading=false}
 }
 function restore(){
  const params=new URLSearchParams(location.search);
  publicType=params.get('type')||'';
  status=params.get('status')||'';
  query=params.get('q')||'';
  page=Math.min(1000000,Math.max(1,parseInt(params.get('page'),10)||1));
  fetchList();
 }
 function update(next=1,typing=false){
  page=next;
  const u=new URL(location.href);
  for(const [key,val] of Object.entries({type:publicType,status,q:query.trim(),page:page>1?page:''})){
   if(val)u.searchParams.set(key,val);else u.searchParams.delete(key);
  }
  history[typing?'replaceState':'pushState'](null,'',u);
  clearTimeout(timer);
  ++request;
  if(typing)timer=setTimeout(fetchList,220);else fetchList();
 }
 function resetFilters(){
  query='';status='';publicType='';
  update();
 }
 onMount(()=>{
  restore();
  window.addEventListener('popstate',restore);
  const motion=matchMedia('(prefers-reduced-motion: reduce)');
  paused=motion.matches;
  const syncMotion=()=>{if(motion.matches)paused=true};
  motion.addEventListener('change',syncMotion);
  const t=setInterval(()=>{if(!paused&&!document.hidden)wall=(wall+1)%images.length},10000);
  return ()=>{
   clearTimeout(timer);
   window.removeEventListener('popstate',restore);
   motion.removeEventListener('change',syncMotion);
   clearInterval(t);
  };
 });
 function turn(delta){
  update(page+delta);
  const behavior=matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth';
  document.querySelector('.hall-directory')?.scrollIntoView({block:'start',behavior});
 }
 function open(x){
  if(onopen)onopen(x);
  else location.assign('/contests/'+encodeURIComponent(x.slug||x.id)+'/');
 }
</script>

<svelte:head><title>赛事大厅 · VNFest</title></svelte:head>
<ContestHeader title="赛事大厅" {auth} hall showAccount={!auth?.user_id}/>
<div class="yq hall">
 <main>
  <section class="yq-hero hall-hero" aria-label="赛事大厅">
   {#each images as image,i}
    <img class="hall-slide" class:visible={wall===i} src={image.src} style={`object-position:${image.focus}`} alt=""/>
   {/each}
   <div class="hall-hero-copy">
    <p class="hall-eyebrow"><span aria-hidden="true"></span>VNFest · 同好会活动</p>
    <h1>赛事大厅</h1>
    <p class="hall-lead">浏览各同好会正在进行的视觉小说评选与投票活动。</p>
    <form class="hall-search" role="search" onsubmit={e=>e.preventDefault()}>
     <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/></svg>
     <input type="search" value={query} oninput={e=>{query=e.currentTarget.value;update(1,true)}} placeholder="搜索活动或同好会" aria-label="搜索活动或同好会"/>
     {#if query}
      <button type="button" class="hall-search-clear" aria-label="清除搜索" onclick={()=>{query='';update()}}>×</button>
     {/if}
    </form>
   </div>
   <div class="hall-progress" aria-hidden="true">
    {#each images as _,i}<span class:active={wall===i}></span>{/each}
   </div>
   <button class="hall-pause" type="button" aria-pressed={paused} onclick={()=>paused=!paused}>{paused?'继续轮换':'暂停轮换'}</button>
  </section>

  <section class="hall-directory" aria-labelledby="hall-directory-title">
   <header class="hall-section-head">
    <div>
     <p class="hall-kicker">活动目录</p>
     <h2 id="hall-directory-title">选择活动进入</h2>
    </div>
    <span class="hall-count" role="status" aria-live="polite">{listLoading?'更新中':(rows.length?(rows.length+(more?'+':''))+' 项活动':'')}</span>
   </header>

   <div class="hall-toolbar">
    <div class="hall-segments" role="group" aria-label="活动类型">
     {#each [['','全部活动'],['twelve','十二器'],['moe','萌战']] as [key,label]}
      <button type="button" class:chosen={key===publicType} aria-pressed={key===publicType} onclick={()=>{publicType=key;update()}}>{label}</button>
     {/each}
    </div>
    <div class="hall-toolbar-end">
     <label class="hall-select">
      <span class="sr-only">活动状态</span>
      <select aria-label="活动状态" value={status} onchange={e=>{status=e.currentTarget.value;update()}}>
       <option value="">全部状态</option><option value="active">进行中</option><option value="paused">已暂停</option><option value="completed">已结束</option>
      </select>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m7 10 5 5 5-5"/></svg>
     </label>
     <button class="hall-refresh" class:spinning={listLoading} aria-label="刷新活动" title="刷新活动" aria-busy={listLoading} onclick={fetchList} disabled={listLoading}>
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" aria-hidden="true"><path d="M20 7v5h-5"/><path d="M4 17v-5h5"/><path d="M6.1 8.3A7.5 7.5 0 0 1 19.8 12M17.9 15.7A7.5 7.5 0 0 1 4.2 12"/></svg>
     </button>
    </div>
   </div>

   {#if listError}
    <div class="hall-blank" role="alert">
     <span class="hall-blank-mark" aria-hidden="true">!</span>
     <div><strong>活动暂时无法加载</strong><p>请稍后重试或刷新页面。</p></div>
     <button type="button" onclick={fetchList}>重试</button>
    </div>
   {:else if listLoading&&!rows.length}
    <div class="hall-blank loading-blank" role="status">
     <span class="hall-loader" aria-hidden="true"></span>
     <div><strong>正在加载活动</strong><p>马上就好。</p></div>
    </div>
   {:else if !rows.length}
    <div class="hall-blank">
     <span class="hall-blank-mark is-soft" aria-hidden="true">∅</span>
     <div>
      {#if status||query||publicType||page>1}<strong>没有符合条件的活动</strong><p>调整筛选条件后再看看。</p>
      {:else}<strong>暂无已发布的活动</strong><p>新活动开放后会出现在这里。</p>{/if}
     </div>
     {#if status||query||publicType||page>1}<button type="button" onclick={resetFilters}>查看全部活动</button>{/if}
    </div>
   {:else}
    {#key listVersion}
     <div class="hall-list" class:is-refreshing={listLoading} aria-busy={listLoading}>
      {#each rows as x,i (x.id)}
       {@const openingThis=opening===String(x.slug||x.id)}
       <article class="hall-row motion-row" style={`--i:${Math.min(i,8)}`}>
        <div class="hall-row-copy">
         <div class="hall-row-meta">
          <span class="hall-type" class:is-moe={x.type==='moe'}>{x.type==='moe'?'萌战':'十二器'}</span>
          <span class="hall-club">{club(x)}</span>
         </div>
         <h3>{x.title}</h3>
        </div>
        <div class="hall-row-phase">
         <span class="hall-phase" class:is-live={isLive(x)}>{phase(x)}</span>
         {#if x.phase_status==='open'&&x.status==='active'&&x.deadline}<small>提醒 · {reminderTime(x.deadline)}</small>{/if}
        </div>
        <button class="hall-enter" class:is-complete={x.status==='completed'} disabled={openingThis} aria-busy={openingThis} onclick={()=>open(x)}>
         <span>{openingThis?'正在进入…':x.status==='completed'?'查看结果':'进入活动'}</span>
         <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>
        </button>
       </article>
      {/each}
     </div>
    {/key}
    {#if page>1||more}
     <nav class="hall-pager" aria-label="翻页">
      <button type="button" disabled={page===1} onclick={()=>turn(-1)}>上一页</button>
      <span>第 {page} 页</span>
      <button type="button" disabled={!more} onclick={()=>turn(1)}>下一页</button>
     </nav>
    {/if}
   {/if}
  </section>
 </main>
</div>

<style>
 :global(body:has(.hall)){background:#f7f3ef;color:#2a2523;color-scheme:light}
 .hall{
  --hall-red:#e74c3c;--hall-red-deep:#bd392c;--hall-red-soft:#fff0ed;
  --hall-gold:#c99a4a;--hall-gold-soft:#f6e8cf;
  --hall-ink:#2a2523;--hall-muted:#7b6e68;--hall-line:#eadfd9;
  --hall-surface:#fffdfb;--hall-surface-soft:#fbf5f1;
  min-height:calc(100vh - 56px);color:var(--hall-ink);
  background:
   radial-gradient(1000px 420px at 88% -8%,rgba(231,76,60,.10),transparent 65%),
   radial-gradient(800px 360px at 0% 14%,rgba(201,154,74,.11),transparent 62%),
   #f7f3ef;
  font:14px/1.65 "Microsoft YaHei UI","Segoe UI",system-ui,sans-serif;
 }
 .hall main{width:100%;max-width:1320px;margin:auto;padding:clamp(18px,3vw,38px) clamp(14px,4vw,40px) 68px}

 .hall .hall-hero{
  min-height:clamp(270px,23vw,330px);padding:clamp(26px,4vw,48px);border-radius:20px;
  background:#2d2320;border:1px solid rgba(255,255,255,.16);
  box-shadow:0 18px 48px rgba(82,45,31,.16);align-items:center;
 }
 .hall .hall-hero:before{
  z-index:-1;background:
   linear-gradient(90deg,rgba(36,22,19,.94) 0%,rgba(45,27,23,.72) 44%,rgba(45,27,23,.12) 100%),
   linear-gradient(0deg,rgba(24,15,13,.52),transparent 56%);
 }
 .hall .hall-slide{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:0;transition:opacity .85s ease,transform 14s linear;z-index:-2}
 .hall .hall-slide.visible{opacity:1;transform:scale(1.035)}
 .hall-hero-copy{position:relative;z-index:1;width:min(100%,540px)}
 .hall-eyebrow{display:flex;align-items:center;gap:9px;margin:0;color:#ffe7e2;font-size:12px;font-weight:650;letter-spacing:.11em}
 .hall-eyebrow span{width:22px;height:2px;border-radius:2px;background:var(--hall-red)}
 .hall .hall-hero h1{margin:10px 0 8px;color:white;font:750 clamp(34px,4.3vw,52px)/1.16 "Microsoft YaHei UI","Segoe UI",system-ui,sans-serif;letter-spacing:-.035em}
 .hall-lead{margin:0;color:rgba(255,247,244,.8);font-size:14px;max-width:40ch}
 .hall-search{
  display:flex;align-items:center;gap:10px;margin-top:22px;padding:0 15px;height:50px;
  border-radius:999px;background:rgba(255,253,251,.96);color:#8a7b74;
  border:1px solid rgba(255,255,255,.4);box-shadow:0 8px 24px rgba(30,15,12,.16);
  transition:box-shadow 180ms ease,background-color 180ms ease;
 }
 .hall-search:focus-within{box-shadow:inset 0 -3px var(--hall-red),0 10px 26px rgba(30,15,12,.2);background:#fff}
 .hall-search input{flex:1;min-width:0;height:100%;border:0;outline:0;background:none;color:#332b28;font-size:14px}
 .hall-search input::placeholder{color:#a1948e}
 .hall-search input::-webkit-search-cancel-button{display:none}
 .hall .hall-search-clear{display:grid;place-items:center;width:28px;height:28px;padding:0;border-radius:50%;border:0;background:#f1e7e2;color:#6d605a;font-size:18px;line-height:1;cursor:pointer}
 .hall .hall-search-clear:hover{background:#eadbd4;color:#382d29}
 .hall-progress{position:absolute;left:clamp(26px,4vw,48px);bottom:22px;display:flex;gap:5px;align-items:center;z-index:2}
 .hall-progress span{width:14px;height:3px;border-radius:99px;background:rgba(255,255,255,.34);transition:width .32s cubic-bezier(.22,1,.36,1),background-color .32s ease}
 .hall-progress span.active{width:30px;background:#ff8174}
 .hall .hall-pause{
  position:absolute;right:16px;bottom:15px;height:32px;padding:0 13px;border-radius:999px;
  border:1px solid rgba(255,255,255,.22);background:rgba(36,23,20,.58);color:#fff;
  font-size:12px;font-weight:550;cursor:pointer;backdrop-filter:blur(8px);transition:background-color .18s ease,transform .18s ease;
 }
 .hall .hall-pause:hover{background:rgba(36,23,20,.78)}
 .hall .hall-pause:active{transform:scale(.97)}

 .hall-directory{margin-top:28px}
 .hall-section-head{display:flex;align-items:flex-end;justify-content:space-between;gap:16px;margin-bottom:14px}
 .hall-kicker{margin:0 0 2px;color:var(--hall-red-deep);font-size:11px;font-weight:700;letter-spacing:.11em}
 .hall-section-head h2{margin:0;color:var(--hall-ink);font:700 clamp(21px,2.4vw,27px)/1.3 "Microsoft YaHei UI",system-ui,sans-serif;letter-spacing:-.02em}
 .hall-count{font-size:12px;color:var(--hall-muted);white-space:nowrap}
 .hall-toolbar{
  display:flex;align-items:center;justify-content:space-between;gap:14px;padding:8px;
  background:rgba(255,253,251,.82);border:1px solid var(--hall-line);border-radius:16px;
  box-shadow:0 8px 24px rgba(87,58,44,.05);margin-bottom:14px;
 }
 .hall-segments{display:flex;align-items:center;gap:4px;padding:4px;border-radius:999px;background:#f3eae5}
 .hall .hall-segments button{
  height:34px;padding:0 16px;border:0;border-radius:999px;background:transparent;color:#766964;
  font:550 13px/1 "Microsoft YaHei UI",system-ui,sans-serif;white-space:nowrap;cursor:pointer;
  transition:background-color .18s ease,color .18s ease,box-shadow .18s ease;
 }
 .hall .hall-segments button:hover{background:#fbf4f0;color:#3a302d}
 .hall .hall-segments button.chosen{background:var(--hall-red);color:#fff;box-shadow:0 5px 14px rgba(231,76,60,.24)}
 .hall-toolbar-end{display:flex;align-items:center;gap:8px;margin-left:auto}
 .hall-select{position:relative;display:flex;align-items:center}
 .hall-select select{
  appearance:none;-webkit-appearance:none;height:36px;min-width:112px;padding:0 34px 0 14px;
  border:1px solid var(--hall-line);border-radius:999px;background:var(--hall-surface);color:#5f544f;
  font:550 12.5px/1 "Microsoft YaHei UI",system-ui,sans-serif;cursor:pointer;outline:0;
  transition:border-color .18s ease,background-color .18s ease;
 }
 .hall-select select:hover{border-color:#d9c7bd;background:#fff}
 .hall-select select:focus-visible{border-color:var(--hall-red);box-shadow:inset 0 -2px var(--hall-red)}
 .hall-select svg{position:absolute;right:12px;pointer-events:none;color:#8b7e78}
 .hall .hall-refresh{
  display:grid;place-items:center;width:36px;height:36px;padding:0;border-radius:999px;
  border:1px solid var(--hall-line);background:var(--hall-surface);color:#5f544f;cursor:pointer;
  transition:border-color .18s ease,background-color .18s ease,color .18s ease;
 }
 .hall .hall-refresh:hover:not(:disabled){border-color:#d9c7bd;background:#fff;color:var(--hall-red-deep)}
 .hall .hall-refresh:disabled{opacity:.55;cursor:default}
 .hall .hall-refresh.spinning svg{animation:hall-spin .8s linear infinite}

 .hall-list{
  background:var(--hall-surface);border:1px solid var(--hall-line);border-radius:16px;overflow:hidden;
  box-shadow:0 10px 28px rgba(87,58,44,.06);transition:opacity .18s ease,transform .18s cubic-bezier(.22,1,.36,1);
 }
 .hall-list.is-refreshing{opacity:.56;transform:translateY(2px);pointer-events:none}
 .hall-row{
  position:relative;display:grid;grid-template-columns:minmax(0,1fr) auto auto;align-items:center;gap:28px;
  padding:20px 24px;overflow-wrap:anywhere;transition:background-color .18s ease;
 }
 .hall-row:before{content:"";position:absolute;left:0;top:16px;bottom:16px;width:3px;border-radius:0 3px 3px 0;background:var(--hall-red);transform:scaleY(0);transform-origin:center;transition:transform .22s cubic-bezier(.22,1,.36,1)}
 .hall-row:hover{background:#fff9f6}
 .hall-row:hover:before{transform:scaleY(1)}
 .hall-row+.hall-row{border-top:1px solid #f0e6e0}
 .hall-row-copy{min-width:0}
 .hall-row-meta{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:5px}
 .hall-type{display:inline-flex;align-items:center;height:22px;padding:0 9px;border-radius:999px;background:var(--hall-red-soft);color:var(--hall-red-deep);font-size:11px;font-weight:650;letter-spacing:.02em}
 .hall-type.is-moe{background:var(--hall-gold-soft);color:#8a641f}
 .hall-club{font-size:12px;color:var(--hall-muted)}
 .hall-row h3{margin:0;color:var(--hall-ink);font:650 18px/1.4 "Microsoft YaHei UI",system-ui,sans-serif;letter-spacing:-.01em}
 .hall-row-phase{text-align:right;min-width:118px}
 .hall-phase{display:inline-flex;align-items:center;gap:6px;font-size:13px;font-weight:600;color:#5f544f;white-space:nowrap}
 .hall-phase.is-live{color:var(--hall-red-deep)}
 .hall-phase.is-live:before{content:"";width:6px;height:6px;border-radius:50%;background:var(--hall-red);box-shadow:0 0 0 3px rgba(231,76,60,.12)}
 .hall-row-phase small{display:block;margin-top:4px;color:#8b7e78;font-size:12px}
 .hall .hall-enter{
  display:inline-flex;align-items:center;justify-content:center;gap:7px;height:38px;padding:0 17px;
  border:1px solid transparent;border-radius:999px;background:var(--hall-red);color:#fff;
  font:600 13px/1 "Microsoft YaHei UI",system-ui,sans-serif;white-space:nowrap;cursor:pointer;
  box-shadow:0 6px 16px rgba(231,76,60,.18);transition:background-color .18s ease,transform .18s ease,box-shadow .18s ease;
 }
 .hall .hall-enter:hover:not(:disabled){background:var(--hall-red-deep);box-shadow:0 8px 18px rgba(189,57,44,.24)}
 .hall .hall-enter:hover:not(:disabled) svg{transform:translateX(2px)}
 .hall .hall-enter:active:not(:disabled){transform:scale(.97)}
 .hall .hall-enter:disabled{opacity:.6;cursor:default}
 .hall .hall-enter svg{transition:transform .18s ease}
 .hall .hall-enter.is-complete{background:var(--hall-surface);border-color:#dfd1ca;color:#6a5d58;box-shadow:none}
 .hall .hall-enter.is-complete:hover:not(:disabled){background:#f7efeb;color:var(--hall-ink)}

 .hall-blank{
  display:flex;align-items:center;gap:14px;min-height:112px;padding:22px 24px;
  background:var(--hall-surface);border:1px solid var(--hall-line);border-radius:16px;color:var(--hall-muted);
 }
 .hall-blank>div{flex:1;min-width:0}
 .hall-blank strong{display:block;color:var(--hall-ink);font-size:14px}
 .hall-blank p{margin:2px 0 0;font-size:12.5px}
 .hall .hall-blank button{height:36px;padding:0 15px;border:1px solid var(--hall-line);border-radius:999px;background:#fff;color:var(--hall-ink);font-size:12.5px;font-weight:600;cursor:pointer}
 .hall .hall-blank button:hover{border-color:var(--hall-red);color:var(--hall-red-deep)}
 .hall-blank-mark{display:grid;place-items:center;width:34px;height:34px;border-radius:50%;background:var(--hall-red-soft);color:var(--hall-red-deep);font-weight:700;flex:none}
 .hall-blank-mark.is-soft{background:#f4ece8;color:#8a7b74}
 .loading-blank{gap:12px}
 .hall-loader{width:17px;height:17px;border:2px solid #e5d7d0;border-top-color:var(--hall-red);border-radius:50%;flex:none;animation:hall-spin .78s linear infinite}

 .hall-pager{display:flex;align-items:center;justify-content:center;gap:14px;padding:24px 0 0;color:var(--hall-muted);font-size:12.5px}
 .hall .hall-pager button{height:34px;padding:0 14px;border:1px solid var(--hall-line);border-radius:999px;background:var(--hall-surface);color:#5f544f;font-size:12.5px;font-weight:550;cursor:pointer}
 .hall .hall-pager button:hover:not(:disabled){border-color:#d8c6bc;background:#fff}
 .hall .hall-pager button:disabled{opacity:.45;cursor:default}
 .sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
 @keyframes hall-spin{to{transform:rotate(360deg)}}

 @media(prefers-reduced-motion:no-preference){
  .hall .hall-slide{transition:opacity .85s ease}
  .hall .hall-slide.visible{transform:none}
  .hall-hero-copy>*{animation:hall-copy-in .42s cubic-bezier(.22,1,.36,1) backwards}
  .hall-hero-copy>*:nth-child(2){animation-delay:55ms}
  .hall-hero-copy>*:nth-child(3){animation-delay:95ms}
  .hall-hero-copy>*:nth-child(4){animation-delay:130ms}
  .hall-row .hall-enter svg{transition:transform .18s cubic-bezier(.22,1,.36,1)}
  @keyframes hall-copy-in{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:translateY(0)}}
 }
 @media(prefers-reduced-motion:reduce){
  .hall *,.hall *:before,.hall *:after{animation:none!important;transition:none!important;scroll-behavior:auto!important}
 }
 @media(max-width:760px){
  .hall main{padding:16px 12px 46px}
  .hall .hall-hero{min-height:266px;padding:24px 20px 58px;border-radius:16px}
  .hall .hall-hero h1{font-size:34px;margin-top:8px}
  .hall-lead{font-size:13px}
  .hall-search{height:48px;margin-top:18px;padding:0 13px}
  .hall-search input{font-size:16px}
  .hall-progress{left:20px;bottom:20px}
  .hall .hall-pause{right:14px;bottom:13px}
  .hall-directory{margin-top:22px}
  .hall-section-head{margin-bottom:12px}
  .hall-toolbar{align-items:stretch;flex-direction:column;gap:8px;padding:8px;border-radius:14px}
  .hall-segments{width:100%;background:#f3eae5}
  .hall .hall-segments button{flex:1;padding:0 8px}
  .hall-toolbar-end{width:100%;margin-left:0}
  .hall-select{flex:1}
  .hall-select select{width:100%}
  .hall-row{grid-template-columns:minmax(0,1fr) auto;gap:12px;padding:17px 16px}
  .hall-row-copy{grid-column:1/-1}
  .hall-row h3{font-size:17px}
  .hall-row-phase{text-align:left;min-width:0}
  .hall .hall-enter{justify-self:end;height:36px;padding:0 14px}
  .hall-blank{padding:18px 16px;flex-wrap:wrap}
  .hall-blank button{margin-left:48px}
 }
 @media(max-width:380px){
  .hall .hall-segments button{font-size:12px;padding:0 4px}
  .hall-row{gap:10px}
  .hall .hall-enter{padding:0 12px}
 }
</style>
