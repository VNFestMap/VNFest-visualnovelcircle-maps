<script>
  import WorkInfo from './components/WorkInfo.svelte';
  import FinalRanking from './components/FinalRanking.svelte';
  import Yanqi from './Yanqi.svelte';
  import TierVote from './components/TierVote.svelte';
  import {onMount,untrack,tick} from 'svelte';
  import Button from './components/shirone/Button.svelte';
  import Card from './components/shirone/Card.svelte';
  import SmoothTabs from './components/SmoothTabs.svelte';
  import CatalogBrowser from './components/CatalogBrowser.svelte';
  import EntryImage from './components/EntryImage.svelte';
  import MatchBallot from './components/MatchBallot.svelte';
  import PlacementBallot from './components/PlacementBallot.svelte';
  import EntryPager from './components/EntryPager.svelte';
  import TwelveChapter from './components/TwelveChapter.svelte';
  import ContestAdmin from './admin/ContestAdmin.svelte';
  import {canManageContest} from './admin/adminModel.js';
  import {resolveContestTemplate} from './contest-template.js';
  import {contestMotion,switchTwelveView} from './twelve-motion.js';
  import {phases,phaseFor,stageName,unitName,statusText,sourceName,sourceStatus,contestFlow} from './presentation.js';
  let {event,auth,ready,busy,code=$bindable(''),api,onNominate,onWithdraw,onParticipate,onVote,onRefresh,onNotice,onEnterAdmin,onLeaveAdmin,onLeave,onUpdatedEvent}=$props();
  const shared=$derived(event.type==='twelve'||event.rules.module==='bracket');
  const template=$derived(resolveContestTemplate(event));
  let view=$state('overview'),stageID=$state(''),unitID=$state(''),drafts=$state({}),mounted=false,lastEvent='',lastCurrent='',tabRoot,navigationSequence=0;
  const descriptions={nomination:'搜索角色或作品，选择来源条目后提名。',qualify:'从提名名单中选出进入正式投票的条目。',voting:'根据本轮规则完成投票或评分。',results:'活动结束后公布最终排名。'};
  let current=$derived(event.stages?.find(s=>s.id===event.current));
  let currentPhase=$derived(event.status==='completed'?'results':phaseFor(current,event.stages));
  let phaseStages=$derived((event.stages||[]).filter(s=>phaseFor(s,event.stages)===view));
  let selectedStage=$derived(phaseStages.find(s=>s.id===stageID)||phaseStages.at(-1));
  let selectedUnit=$derived(selectedStage?.units?.find(u=>u.id===unitID)||selectedStage?.units?.[0]);
  let entries=$derived(Object.fromEntries((event.entries||[]).map(x=>[x.id,x])));
  let draftKey=$derived(selectedStage&&selectedUnit?selectedStage.id+':'+selectedUnit.id:'');
  let values=$derived(drafts[draftKey]??selectedUnit?.ballot?.values??{});
  let memberRequired=$derived(shared&&event.rules.identity==='account'&&event.rules.members_only&&auth?.user_id&&
    !auth.memberships?.some(m=>Number(m.club_id)===Number(event.club_id)&&m.country===event.country&&m.status==='active'));
  let writable=$derived(!memberRequired&&!!selectedStage&&selectedStage.id===event.current&&event.status==='active'&&selectedStage.status==='open');
  let selectedStatus=$derived(selectedStage?.status);
  let selectionLimit=$derived(['moe','medals'].includes(selectedStage?.kind)?1:selectedStage?.rules.max_select||0);
  let nominationPage=$state([]),ballotPage=$state([]),historyPage=$state([]),matchQuery=$state(''),matchFilter=$state('all');
  let canManage=$derived(shared&&canManageContest(auth,event));
  let placementVotes=$derived((selectedStage?.units||[]).filter(u=>u.group_vote&&u.entries.length>1));
  let votingMatches=$derived((selectedStage?.units||[]).filter(u=>!u.group_vote&&u.entries.length>1));
  let byes=$derived((selectedStage?.units||[]).filter(u=>!u.group_vote&&u.entries.length===1));
  let pooled=$derived(selectedStage?.kind==='qualify' && !!selectedStage.rules.module);
  function validUnit(u){
    const n=Object.keys(matchValues(u)).length;
    return u.score_mode?n===u.entries.length:n>=(pooled?selectedStage.rules.minimum:1)&&n<=selectionLimit;
  }
  let completePools=$derived(pooled?selectedStage.units.filter(validUnit).length:0);
  let canSubmit=$derived(pooled?completePools===selectedStage.units.length:selectedUnit&&validUnit(selectedUnit));
  function pending(unit){const draft=drafts[selectedStage.id+':'+unit.id];return !unit.ballot||(draft!==undefined&&JSON.stringify(draft)!==JSON.stringify(unit.ballot.values))}
  let filteredMatches=$derived(votingMatches.filter(u=>(!matchQuery||[unitName(selectedStage,u,event.stages),...u.entries.map(id=>entries[id]?.title||'')].join(' ').toLocaleLowerCase().replace(/\s+/g,'').includes(matchQuery.trim().toLocaleLowerCase().replace(/\s+/g,'')))&&(matchFilter==='all'||(matchFilter==='pending'?pending(u):!pending(u)))));
  const name=id=>entries[id]?.title||'条目不可用';
  function normalize(){
    if(view==='admin'){stageID='';unitID='';return}
    const all=(event.stages||[]).filter(s=>phaseFor(s,event.stages)===view);
    if(!all.some(s=>s.id===stageID))stageID=all.find(s=>s.id===event.current)?.id||all.at(-1)?.id||'';
    const stage=all.find(s=>s.id===stageID);
    if(!stage?.units?.some(u=>u.id===unitID))unitID=stage?.units?.[0]?.id||'';
  }
  function locationView(){
    const requested=new URLSearchParams(location.search).get('view');
    if(requested==='voting' && event.rules.module==='direct')return event.status==='completed'?'results':'qualify';
    if(requested==='admin')return canManage?'admin':'';
    return phases.some(x=>x.id===requested)?requested:'';
  }
  function readLocation(){
    const p=new URLSearchParams(location.search),requested=locationView();
    view=requested||(shared?'overview':currentPhase);
    stageID=p.get('stage')||'';unitID=p.get('unit')||'';normalize();saveURL(false);
  }
  function saveURL(push){
    const u=new URL(location.href);u.searchParams.set('view',view);
    for(const [key,value]of [['stage',stageID],['unit',unitID]]){if(value)u.searchParams.set(key,value);else u.searchParams.delete(key)}
    if(view!=='admin')u.searchParams.delete('tab');
    if(u.href!==location.href)history[push?'pushState':'replaceState']({},'',u);
  }
  function ownsCurrentLocation(){
    const parts=location.pathname.split('/').filter(Boolean);
    if(parts[0]!=='contests'||!parts[1])return false;
    try{return decodeURIComponent(parts[1])===String(event.slug||event.id)}catch{return false}
  }
  async function readHistoryLocation(){
    if(!ownsCurrentLocation())return;
    const sequence=++navigationSequence;
    const p=new URLSearchParams(location.search),requested=locationView();
    const next=requested||(shared?'overview':currentPhase);
    if(next!==view){
      if(next==='admin'){
        if(!canManage){if(sequence===navigationSequence)saveURL(false);return}
        const ok=await onEnterAdmin?.();
        if(sequence!==navigationSequence||ok===false){if(sequence===navigationSequence)saveURL(false);return}
      }else if(view==='admin'){
        const ok=await onLeaveAdmin?.();
        if(sequence!==navigationSequence||ok===false){if(sequence===navigationSequence)saveURL(false);return}
      }
    }
    if(sequence!==navigationSequence)return;
    const nextStage=p.get('stage')||'',nextUnit=p.get('unit')||'';
    await switchTwelveView(async()=>{
      if(sequence!==navigationSequence)return;
      view=next;stageID=nextStage;unitID=nextUnit;normalize();saveURL(false);await tick();
    });
  }
  async function navigate(next,level='view'){
    if(level==='view'&&next===view)return;
    const sequence=++navigationSequence,viewChanged=level==='view'&&next!==view;
    if(level==='view'&&next==='admin'){
      if(!canManage){onNotice?.('当前账号没有管理此活动的权限。');return}
      const ok=await onEnterAdmin?.();
      if(sequence!==navigationSequence||ok===false)return;
    }else if(level==='view'&&view==='admin'){
      const ok=await onLeaveAdmin?.();
      if(sequence!==navigationSequence||ok===false)return;
    }
    if(sequence!==navigationSequence)return;
    const update=async()=>{
      if(sequence!==navigationSequence)return;
      if(level==='view'){view=next;stageID='';unitID=''}else if(level==='stage'){stageID=next;unitID=''}else unitID=next;
      normalize();saveURL(true);await tick();
      if(viewChanged)window.scrollTo(0,0);
    };
    await switchTwelveView(update);
  }
  $effect(()=>{const id=event.id,currentID=event.current;untrack(()=>{if(!mounted)return;if(lastEvent!==id){lastEvent=id;lastCurrent=currentID;drafts={};readLocation()}else if(lastCurrent!==currentID){const wasCurrent=stageID===lastCurrent;lastCurrent=currentID;if(wasCurrent&&view!=='admin'){view=currentPhase;stageID=currentID;unitID=''}normalize();saveURL(false)}})});
  onMount(()=>{mounted=true;lastEvent=event.id;lastCurrent=event.current;readLocation();const pop=()=>readHistoryLocation();window.addEventListener('popstate',pop);tick().then(()=>{const selected=tabRoot?.querySelector('[aria-selected="true"]');const row=selected?.parentElement;if(row)row.scrollLeft=Math.max(0,selected.offsetLeft-(row.clientWidth-selected.offsetWidth)/2)});return()=>{window.removeEventListener('popstate',pop)}});
  function changeValue(id,n){if(!writable||!ready)return;const next={...values};if(n)next[id]=n;else delete next[id];drafts={...drafts,[draftKey]:next}}
  function toggle(id){
    if(!writable||!ready)return;
    const next={...values},max=['moe','medals'].includes(selectedStage.kind)?1:selectedStage.rules.max_select;
    if(next[id])delete next[id];else if(max===1){drafts={...drafts,[draftKey]:{[id]:1}};return}else if(Object.keys(next).length>=max){onNotice(`最多选择 ${max} 项。`);return}else next[id]=1;
    drafts={...drafts,[draftKey]:next};
  }
  async function submit(){
    if(!writable||!ready||busy||!canSubmit)return;
    if(pooled){
      const stage=selectedStage;
      const combined=Object.assign({},...stage.units.map(matchValues));
      if(await onVote({stage_id:stage.id,values:combined})){
        const next={...drafts};
        for(const u of stage.units)delete next[stage.id+':'+u.id];
        drafts=next;
      }
      return;
    }
    const key=draftKey;const ok=await onVote({stage_id:selectedStage.id,unit_id:selectedUnit.id,values:JSON.parse(JSON.stringify(values))});if(ok){const next={...drafts};delete next[key];drafts=next}}
  function matchValues(unit){return drafts[selectedStage.id+':'+unit.id]??unit.ballot?.values??{}}
  function selectMatch(unit,id){if(!writable||!ready||busy)return;const key=selectedStage.id+':'+unit.id;drafts={...drafts,[key]:matchValues(unit)[id]?{}:{[id]:1}};unitID=unit.id;saveURL(false)}
  async function submitMatch(unit){if(!writable||!ready)return;const key=selectedStage.id+':'+unit.id;const ok=await onVote({stage_id:selectedStage.id,unit_id:unit.id,values:JSON.parse(JSON.stringify(matchValues(unit)))});if(ok){const next={...drafts};delete next[key];drafts=next}}
  function scoreText(score,unit){return selectedStage.kind==='final'&&selectedStage.rules.module==='tier'?score.total+' 分'+(selectedStage.rules.tier_countback?` · S ${score.s_count||0} / A ${score.a_count||0}`:''):unit.score_mode?(score.count?(score.total/score.count).toFixed(2):'—')+' 分':score.total+' 票'}
</script>

{#if shared}
  <Yanqi {event} {auth} {memberRequired} {ready} {busy} bind:code {onNominate} {onWithdraw} {onParticipate} {onRefresh} {view} {currentPhase} {current} {navigate} {onLeave} {writable} {selectedStage} {template}>
    {@render phaseContent()}
  </Yanqi>
{:else}
<main class="public-page participation-page contest-participation" class:twelve-participation={event.type==='twelve'} class:moe-participation={event.type==='moe'}>
  <TwelveChapter {event} {view} {current} {currentPhase}/>
  <div class="participation-content">

  <div class="phase-nav" bind:this={tabRoot}><SmoothTabs items={phases.map(p=>({...p,current:p.id===currentPhase}))} value={view} onchange={id=>navigate(id)} label="活动阶段" prefix="phase" panelId="phase-panel" className="phase-tabs"/></div>
  <section id="phase-panel" class="phase-panel" role="tabpanel" aria-labelledby={'phase-'+view} tabindex="0">
   {#key view}
   <div class="panel-enter" use:contestMotion={{enabled:true,key:view}}>
    {@render phaseContent()}
   </div>{/key}
  </section>
  </div>
</main>
{/if}
{#snippet phaseContent()}
    {#if view==='admin'}
      <ContestAdmin {event} {auth} {api} {busy} onUpdated={onUpdatedEvent} onBack={()=>navigate('overview')} notify={onNotice}/>
    {:else if view==='overview'}
      <div class="section-head"><h2>活动概览</h2><span class="chip">{statusText(event.status)}</span></div>
      {#if event.description}<p class="event-description">{event.description}</p>{/if}
      <dl class="overview-facts"><dt>主办同好会</dt><dd>{event.club_name||'主办同好会'}</dd><dt>参与方式</dt><dd>{{anonymous:'直接匿名',code:'参与码',account:'平台账号登录'}[event.rules.identity]}</dd><dt>正式入选</dt><dd>{event.rules.count} {event.type==='moe'?'名角色':'部作品'}</dd><dt>结果公开</dt><dd>{event.rules.visibility==='realtime'?'实时公开':'每轮结束后公开'}</dd></dl>
      <h3 class="subheading">活动规则</h3><p>提名 → 海选 → {contestFlow(event)}。</p><p>每轮由管理员手动截止并确认推进。平票先加赛，必要时裁定并记录。</p>
      {#if event.rules.identity==='anonymous'}<p class="hint">按浏览器身份防重，清除数据或更换设备可能重复参与。</p>{/if}
      <Button label={event.status==='completed'?'查看结果':'前往当前阶段'} onclick={()=>navigate(currentPhase)}/>
    {:else if view==='results'}
      {#if event.status==='completed' && shared}
        <FinalRanking {event} {entries}/>
      {:else if event.status==='completed'}<div class="section-head"><h2>最终结果</h2><img class="chibi-small" src={template.emblem} alt=""/></div><div class="final-ranking">{#each event.results||[] as id,i}<div class="result-row" class:leading-result={i<3}><b aria-label={'第 '+(i+1)+' 名'}>{String(i+1).padStart(event.type==='twelve'?2:1,'0')}</b><EntryImage entry={entries[id]} variant="result-thumb"/><div class="result-copy"><strong>{name(id)}</strong>{#if event.type==='twelve'&&entries[id]?.original&&entries[id].original!==name(id)}<small>{entries[id].original}</small>{/if}</div></div>{/each}</div>
      {:else}<div class="empty"><img src={template.chibi} alt=""/><h2>结果尚未公布</h2><p>活动结束后在这里查看{event.rules.module==='direct'?'入选作品':'最终排名'}。</p></div>{/if}
      {#if event.operations?.length}<details><summary>活动调整记录</summary>{#each event.operations as op}<p>{op.reason} · {new Date(op.at*1000).toLocaleString('zh-CN')}</p>{/each}</details>{/if}
    {:else if !selectedStage}
      <div class="empty"><img src={template.chibi} alt=""/><h2>尚未开始</h2><p>{descriptions[view]}</p></div>
    {:else}
      {#if phaseStages.length>1}<SmoothTabs items={phaseStages.map(s=>({id:s.id,label:stageName(s,event.stages),current:s.id===event.current}))} value={selectedStage.id} onchange={id=>navigate(id,'stage')} label="活动轮次" prefix="round" className="round-tabs"/>{/if}
      <div class="phase-heading"><div><h2>{stageName(selectedStage,event.stages)}</h2><span class="hint">{statusText(selectedStatus)}{selectedStage.status!=='ready'&&selectedStage.deadline?' · 提醒时间 '+new Date(selectedStage.deadline*1000).toLocaleString('zh-CN'):''}</span></div>{#if selectedStage.id===event.current}<Button label="刷新状态" variant="text" disabled={busy} onclick={onRefresh}/>{/if}</div>
      {#if !writable}<div class="read-only-notice">{memberRequired&&selectedStage.status==='open'?'仅本同好会成员可参与。':selectedStage.status==='ready'?'等待本轮开启。':event.status==='paused'&&selectedStage.id===event.current?'本轮已暂停，已提交记录保留。':selectedStage.status==='settled'?'本阶段已结束，仅供查看。':'当前阶段暂不接受提交。'}</div>{/if}
      {#if writable&&!ready}<Card variant="outlined" radius="l"><div class="participation-entry"><h3>参与活动</h3>{#if event.rules.identity==='code'}<label>参与码<input autocomplete="off" bind:value={code}/></label>{:else if event.rules.identity==='account'&&!auth?.user_id}<a href={'/login.html?redirect='+encodeURIComponent(location.pathname+location.search)}>登录后参与</a>{/if}{#if event.rules.identity!=='account'||auth?.user_id}<Button label={event.rules.identity==='code'?'验证参与码':'确认参与'} disabled={busy} onclick={onParticipate}/>{/if}</div></Card>{/if}
      {#if selectedStage.kind==='nomination'}
        {#if writable}<CatalogBrowser type={event.type==='moe'?'character':'work'} entries={event.entries} canNominate={ready} {writable} {busy} identity={event.rules.identity} onnominate={onNominate}/>{/if}
        <h3 class="subheading">已收录提名</h3><EntryPager items={event.entries.filter(x=>x.status==='active')} bind:visible={nominationPage} label={event.type==='moe'?'角色':'作品'}/>{#each nominationPage as x (x.id)}<div class="nomination-entry"><EntryImage entry={x} variant="list-thumb"/><div><strong>{x.title}</strong>{#if x.original&&x.original!==x.title}<small>{x.original}</small>{/if}{#if x.work}<small>{x.work}</small>{/if}<small>{x.sources?.map(s=>sourceName(s.provider)).join(' / ')||'管理员补充'}</small></div></div>{/each}
      {:else if event.type==='moe'&&view==='voting'&&!(selectedStage.kind==='runoff'&&selectedStage.units.some(unit=>unit.entries.length>2))}
        {#if votingMatches.length}
          <div class="match-filter entry-filter"><input type="search" aria-label="搜索场次或角色" placeholder="搜索场次或角色" bind:value={matchQuery}/><select aria-label="场次状态" bind:value={matchFilter}><option value="all">全部场次</option><option value="pending">未提交</option><option value="submitted">已提交</option></select><span class="hint">{filteredMatches.length} 场</span></div>
          <div class="match-list">{#each filteredMatches as match (match.id)}<MatchBallot unit={match} label={unitName(selectedStage,match,event.stages)} {entries} values={matchValues(match)} {writable} {ready} {busy} settled={selectedStage.status==='settled'} onselect={id=>selectMatch(match,id)} onsubmit={()=>submitMatch(match)}/>{/each}</div>
          {#if !filteredMatches.length}<p class="hint">没有符合条件的场次。</p>{/if}
        {/if}
        {#if placementVotes.length}
          <section class="placement-section" aria-label="排位投票">
            <h3 class="placement-section-title">排位投票</h3>
            <div class="placement-votes">
              {#each placementVotes as vote (vote.id)}
                <PlacementBallot unit={vote} label={unitName(selectedStage,vote,event.stages)} {entries} values={matchValues(vote)} {writable} {ready} {busy} settled={selectedStage.status==='settled'} onselect={id=>selectMatch(vote,id)} onsubmit={()=>submitMatch(vote)}/>
              {/each}
            </div>
          </section>
        {/if}
        {#if byes.length}<details class="bye-list"><summary>轮空 {byes.length} 项</summary>{#each byes as match}<div class="nomination-entry"><span class="hint">{unitName(selectedStage,match,event.stages)}</span><EntryImage entry={entries[match.entries[0]]} variant="list-thumb"/><strong>{name(match.entries[0])}</strong><small>轮空晋级</small></div>{/each}</details>{/if}
      {:else if selectedUnit}
        {#if selectedStage.units.length>1}<SmoothTabs items={selectedStage.units.map(u=>({id:u.id,label:unitName(selectedStage,u,event.stages)+(pooled&&writable?' · '+Object.keys(matchValues(u)).length:(u.ballot?' · 已提交':''))}))} value={selectedUnit.id} onchange={id=>navigate(id,'unit')} label={event.type==='moe'?'投票场次':'投票分组'} prefix="unit" className="unit-tabs"/>{/if}
        {#key selectedUnit.id}<div class="panel-enter unit-panel" use:contestMotion={{enabled:true,key:selectedUnit.id}}>
          {#if selectedStage.units.length>1&&!pooled}<h3>{unitName(selectedStage,selectedUnit,event.stages)}</h3>{/if}
          {#if selectedStage.status==='settled'}
            <EntryPager items={(selectedUnit.results||[]).map(s=>({...entries[s.entry],score:s}))} bind:visible={historyPage} label="结果"/>
            {#if shared}
             <div class="work-grid history-grid">
              {#each historyPage as item (item.id)}
               <div class="work-tile"><WorkInfo entry={item} rank={item.score.position}><strong>{scoreText(item.score,selectedUnit)}</strong></WorkInfo></div>
              {/each}
             </div>
            {:else}{#each historyPage as item}{@const score=item.score}<div class="row"><span class="result-entry-name"><EntryImage entry={entries[score.entry]} variant="result-thumb"/>{score.position}. {name(score.entry)}</span><span>{scoreText(score,selectedUnit)}</span></div>{/each}{/if}
          {:else if selectedStage.kind==='final' && event.rules.module==='tier'}
            {#if writable && ready}
            <TierVote countback={selectedStage.rules.tier_countback} user={auth.user_id} unit={selectedUnit} {entries} {busy} submit={values=>onVote({stage_id:selectedStage.id,unit_id:selectedUnit.id,values})}/>
            {:else}
              <p>四组各 12 部，每组 S、A、B、C 各 3 部，分别计 4、3、2、1 分。</p>
              {#each selectedUnit.entries as id}
                <div class="row"><span>{name(id)}</span><strong>{selectedUnit.ballot?'我的分档 · '+('CBAS'[selectedUnit.ballot.values[id]-1]):''}</strong></div>
              {/each}
            {/if}
          {:else if selectedUnit.entries.length===1}<p>本场轮空，无需投票。</p><div class="row">{name(selectedUnit.entries[0])}</div>
          {:else}
            <p class="hint ballot-rule">{pooled?`每组选 ${selectedStage.rules.minimum}–${selectionLimit} ${event.type==='moe'?'名':'部'}，全部选完统一提交。`:selectedUnit.score_mode?'请为本组全部条目评分（一至十分）。':['moe','medals'].includes(selectedStage.kind)?'本场选择一名。':`最多选择 ${selectedStage.rules.max_select} 项。`}{writable&&!pooled?' 管理员截止前可修改提交。':''}</p>
            <EntryPager items={selectedUnit.entries.map(id=>entries[id]).filter(Boolean)} selected={Object.keys(values)} selectable={true} bind:visible={ballotPage} label={event.type==='moe'?'角色':'作品'}/>
            <div class="ballot-list" class:work-grid={pooled} class:duel={['moe','medals'].includes(selectedStage.kind)}>
            {#each ballotPage as x (x.id)}{@const id=x.id}{#if pooled}
             <div class="work-tile" class:selected={!!values[id]}>
              <WorkInfo entry={x}>
               {#if writable}<button class="work-pick" type="button" aria-label={'选择 '+x.title} aria-pressed={!!values[id]} disabled={!ready||busy} onclick={()=>toggle(id)}>{values[id]?'✓':'+'}</button>
               {:else if values[id]}<small>已选</small>{/if}
               {#if selectedUnit.tally}<small>{selectedUnit.tally[id]||0} 票</small>{/if}
              </WorkInfo>
             </div>
            {:else}<div class="ballot-item" class:selected={!!values[id]}>
              <EntryImage entry={x} variant="ballot-image"/>
              <div class="ballot-copy"><div class="ballot-description"><strong>{x?.title||'未命名条目'}</strong><small class="ballot-work" aria-hidden={!(x?.work||(event.type==='twelve'&&x?.original!==x?.title&&x?.original))}>{x?.work||(event.type==='twelve'&&x?.original!==x?.title&&x?.original)||'\u00a0'}</small></div><div class="ballot-actions">
                {#if selectedUnit.score_mode}<label class="score-label">评分<select aria-label={(x?.title||'条目')+'评分'} disabled={!writable||!ready||busy} value={values[id]||''} onchange={e=>changeValue(id,Number(e.currentTarget.value))}><option value="">未评分</option>{#each Array.from({length:10},(_,j)=>j+1) as n}<option value={n}>{n}</option>{/each}</select></label>
                {:else if writable}<Button label={values[id]?'已选择':'选择'} variant={values[id]?'filled':'outlined'} disabled={!ready||busy} onclick={()=>toggle(id)}/>{:else if values[id]}<small>我的选择</small>{/if}
                {#if selectedUnit.tally}<small>{selectedUnit.score_mode?(selectedUnit.rating_counts[id]?(selectedUnit.tally[id]/selectedUnit.rating_counts[id]).toFixed(2):'—')+' 分':(selectedUnit.tally[id]||0)+' 票'}</small>{/if}
              </div></div></div>{/if}{/each}
            </div>
            {#if writable}<div class="actionbar sticky"><div class="ballot-progress"><strong>{selectedUnit.score_mode?`已评分 ${Object.keys(values).length} / ${selectedUnit.entries.length} 部`:`已选择 ${Object.keys(values).length} ${event.type==='moe'?'名':'部'} · 还可选择 ${Math.max(0,selectionLimit-Object.keys(values).length)} ${event.type==='moe'?'名':'部'}`}</strong><span>{pooled?`达标 ${completePools}/${selectedStage.units.length} 组 · ${selectedStage.units.every(u=>!pending(u))?'已提交':'待提交'}`:pending(selectedUnit)?'待提交':'已提交，可在管理员截止前修改'}</span></div>
              {#if pooled&&!canSubmit&&validUnit(selectedUnit)}
                <Button label="下一未完成组" disabled={busy||!ready} onclick={()=>{navigate(selectedStage.units.find(u=>!validUnit(u)).id,'unit');window.scrollTo(0,0)}}/>
              {:else}<Button label={pooled?'提交全部分组':'确认提交'} disabled={busy||!ready||!canSubmit} onclick={submit}/>{/if}</div>{/if}
          {/if}
        </div>{/key}
      {/if}
    {/if}
{/snippet}
