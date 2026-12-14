<script>
  import {onMount,untrack,tick} from 'svelte';
  import Button from './components/shirone/Button.svelte';
  import Card from './components/shirone/Card.svelte';
  import SmoothTabs from './components/SmoothTabs.svelte';
  import CatalogBrowser from './components/CatalogBrowser.svelte';
  import EntryImage from './components/EntryImage.svelte';
  import MatchBallot from './components/MatchBallot.svelte';
  import EntryPager from './components/EntryPager.svelte';
  import TwelveChapter from './components/TwelveChapter.svelte';
  import {contestMotion,switchTwelveView} from './twelve-motion.js';
  import {phases,phaseFor,stageName,unitName,statusText,sourceName,sourceStatus} from './presentation.js';
  let {event,auth,ready,busy,code=$bindable(''),onNominate,onParticipate,onVote,onRefresh,onNotice}=$props();
  let view=$state('overview'),stageID=$state(''),unitID=$state(''),drafts=$state({}),clock=$state(Date.now()/1000),mounted=false,lastEvent='',lastCurrent='',timer,tabRoot;
  const descriptions={nomination:'搜索角色或作品，选择来源条目后提名。',qualify:'从提名名单中选出进入正式投票的条目。',voting:'根据本轮规则完成投票或评分。',results:'活动结束后公布最终排名。'};
  let current=$derived(event.stages?.find(s=>s.id===event.current));
  let currentPhase=$derived(event.status==='completed'?'results':phaseFor(current,event.stages));
  let phaseStages=$derived((event.stages||[]).filter(s=>phaseFor(s,event.stages)===view));
  let selectedStage=$derived(phaseStages.find(s=>s.id===stageID)||phaseStages.at(-1));
  let selectedUnit=$derived(selectedStage?.units?.find(u=>u.id===unitID)||selectedStage?.units?.[0]);
  let entries=$derived(Object.fromEntries((event.entries||[]).map(x=>[x.id,x])));
  let draftKey=$derived(selectedStage&&selectedUnit?selectedStage.id+':'+selectedUnit.id:'');
  let values=$derived(drafts[draftKey]??selectedUnit?.ballot?.values??{});
  let writable=$derived(!!selectedStage&&selectedStage.id===event.current&&event.status==='active'&&selectedStage.status==='open'&&clock<selectedStage.deadline);
  let selectedStatus=$derived(selectedStage?.status==='open'&&clock>=selectedStage.deadline?'closed':selectedStage?.status);
  let selectionLimit=$derived(['moe','medals'].includes(selectedStage?.kind)?1:selectedStage?.rules.max_select||0);
  let nominationPage=$state([]),ballotPage=$state([]),historyPage=$state([]),matchQuery=$state(''),matchFilter=$state('all');
  let votingMatches=$derived((selectedStage?.units||[]).filter(u=>u.entries.length>1));
  let byes=$derived((selectedStage?.units||[]).filter(u=>u.entries.length===1));
  function pending(unit){const draft=drafts[selectedStage.id+':'+unit.id];return !unit.ballot||(draft!==undefined&&JSON.stringify(draft)!==JSON.stringify(unit.ballot.values))}
  let filteredMatches=$derived(votingMatches.filter(u=>(!matchQuery||[unitName(selectedStage,u,event.stages),...u.entries.map(id=>entries[id]?.title||'')].join(' ').toLocaleLowerCase().replace(/\s+/g,'').includes(matchQuery.trim().toLocaleLowerCase().replace(/\s+/g,'')))&&(matchFilter==='all'||(matchFilter==='pending'?pending(u):!pending(u)))));
  const name=id=>entries[id]?.title||'条目不可用';
  function normalize(){
    const all=(event.stages||[]).filter(s=>phaseFor(s,event.stages)===view);
    if(!all.some(s=>s.id===stageID))stageID=all.find(s=>s.id===event.current)?.id||all.at(-1)?.id||'';
    const stage=all.find(s=>s.id===stageID);
    if(!stage?.units?.some(u=>u.id===unitID))unitID=stage?.units?.[0]?.id||'';
  }
  function readLocation(){const p=new URLSearchParams(location.search);view=phases.some(x=>x.id===p.get('view'))?p.get('view'):currentPhase;stageID=p.get('stage')||'';unitID=p.get('unit')||'';normalize();saveURL(false)}
  function saveURL(push){const u=new URL(location.href);u.searchParams.set('view',view);for(const [key,value]of [['stage',stageID],['unit',unitID]]){if(value)u.searchParams.set(key,value);else u.searchParams.delete(key)}if(u.href!==location.href)history[push?'pushState':'replaceState']({},'',u)}
  async function navigate(next,level='view'){
    const update=async()=>{if(level==='view'){view=next;stageID='';unitID=''}else if(level==='stage'){stageID=next;unitID=''}else unitID=next;normalize();saveURL(true);await tick()};
    await switchTwelveView(update);
  }
  $effect(()=>{const id=event.id,currentID=event.current;untrack(()=>{if(!mounted)return;if(lastEvent!==id){lastEvent=id;lastCurrent=currentID;drafts={};readLocation()}else if(lastCurrent!==currentID){const wasCurrent=stageID===lastCurrent;lastCurrent=currentID;if(wasCurrent){view=currentPhase;stageID=currentID;unitID=''}normalize();saveURL(false)}})});
  onMount(()=>{mounted=true;lastEvent=event.id;lastCurrent=event.current;readLocation();timer=setInterval(()=>clock=Date.now()/1000,1000);const pop=()=>readLocation();window.addEventListener('popstate',pop);tick().then(()=>{const selected=tabRoot?.querySelector('[aria-selected="true"]');const row=selected?.parentElement;if(row)row.scrollLeft=Math.max(0,selected.offsetLeft-(row.clientWidth-selected.offsetWidth)/2)});return()=>{clearInterval(timer);window.removeEventListener('popstate',pop)}});
  function changeValue(id,n){if(!writable||!ready)return;const next={...values};if(n)next[id]=n;else delete next[id];drafts={...drafts,[draftKey]:next}}
  function toggle(id){
    if(!writable||!ready)return;
    const next={...values},max=['moe','medals'].includes(selectedStage.kind)?1:selectedStage.rules.max_select;
    if(next[id])delete next[id];else if(max===1){drafts={...drafts,[draftKey]:{[id]:1}};return}else if(Object.keys(next).length>=max){onNotice(`最多选择 ${max} 项。`);return}else next[id]=1;
    drafts={...drafts,[draftKey]:next};
  }
  async function submit(){if(!writable||!ready)return;const key=draftKey;const ok=await onVote({stage_id:selectedStage.id,unit_id:selectedUnit.id,values:JSON.parse(JSON.stringify(values))});if(ok){const next={...drafts};delete next[key];drafts=next}}
  function matchValues(unit){return drafts[selectedStage.id+':'+unit.id]??unit.ballot?.values??{}}
  function selectMatch(unit,id){if(!writable||!ready||busy)return;const key=selectedStage.id+':'+unit.id;drafts={...drafts,[key]:matchValues(unit)[id]?{}:{[id]:1}};unitID=unit.id;saveURL(false)}
  async function submitMatch(unit){if(!writable||!ready)return;const key=selectedStage.id+':'+unit.id;const ok=await onVote({stage_id:selectedStage.id,unit_id:unit.id,values:JSON.parse(JSON.stringify(matchValues(unit)))});if(ok){const next={...drafts};delete next[key];drafts=next}}
  function scoreText(score,unit){return unit.score_mode?(score.count?(score.total/score.count).toFixed(2):'—')+' 分':score.total+' 票'}
</script>

<main class="public-page participation-page contest-participation" class:twelve-participation={event.type==='twelve'} class:moe-participation={event.type==='moe'}>
  <TwelveChapter {event} {view} {current} {currentPhase} {clock}/>
  <div class="participation-content">

  <div class="phase-nav" bind:this={tabRoot}><SmoothTabs items={phases.map(p=>({...p,current:p.id===currentPhase}))} value={view} onchange={id=>navigate(id)} label="活动阶段" prefix="phase" panelId="phase-panel" className="phase-tabs"/></div>
  <section id="phase-panel" class="phase-panel" role="tabpanel" aria-labelledby={'phase-'+view} tabindex="0">
   {#key view}
   <div class="panel-enter" use:contestMotion={{enabled:true,key:view}}>
    {#if view==='overview'}
      <div class="section-head"><h2>活动概览</h2><span class="chip">{statusText(event.status)}</span></div>
      {#if event.description}<p class="event-description">{event.description}</p>{/if}
      <dl class="overview-facts"><dt>主办同好会</dt><dd>{event.club_name||'主办同好会'}</dd><dt>参与方式</dt><dd>{{anonymous:'直接匿名',code:'参与码',account:'平台账号登录'}[event.rules.identity]}</dd><dt>正式入选</dt><dd>{event.rules.count} {event.type==='moe'?'名角色':'部作品'}</dd><dt>结果公开</dt><dd>{event.rules.visibility==='realtime'?'实时公开':'每轮结束后公开'}</dd></dl>
      <h3 class="subheading">活动规则</h3><p>提名 → 海选 → {event.type==='moe'?'一对一淘汰，含决赛与季军赛':'四组各晋级三部，再进行十二强决选'}。</p><p>每轮截止后由管理员确认推进。平票先加赛，必要时裁定并记录。</p>
      {#if event.rules.identity==='anonymous'}<p class="hint">按浏览器身份防重，清除数据或更换设备可能重复参与。</p>{/if}
      <Button label={event.status==='completed'?'查看结果':'前往当前阶段'} onclick={()=>navigate(currentPhase)}/>
    {:else if view==='results'}
      {#if event.status==='completed'}<div class="section-head"><h2>最终结果</h2><img class="chibi-small" src="/contest-assets/chibi/chibi-134.webp" alt=""/></div><div class="final-ranking">{#each event.results||[] as id,i}<div class="result-row" class:leading-result={i<3}><b aria-label={'第 '+(i+1)+' 名'}>{String(i+1).padStart(event.type==='twelve'?2:1,'0')}</b><EntryImage entry={entries[id]} variant="result-thumb"/><div class="result-copy"><strong>{name(id)}</strong>{#if event.type==='twelve'&&entries[id]?.original&&entries[id].original!==name(id)}<small>{entries[id].original}</small>{/if}</div></div>{/each}</div>
      {:else}<div class="empty"><img src="/contest-assets/chibi/chibi-101.webp" alt=""/><h2>结果尚未公布</h2><p>活动结束后在这里查看最终排名。</p></div>{/if}
      {#if event.operations?.length}<details><summary>活动调整记录</summary>{#each event.operations as op}<p>{op.reason} · {new Date(op.at*1000).toLocaleString('zh-CN')}</p>{/each}</details>{/if}
    {:else if !selectedStage}
      <div class="empty"><img src="/contest-assets/chibi/chibi-101.webp" alt=""/><h2>尚未开始</h2><p>{descriptions[view]}</p></div>
    {:else}
      {#if phaseStages.length>1}<SmoothTabs items={phaseStages.map(s=>({id:s.id,label:stageName(s,event.stages),current:s.id===event.current}))} value={selectedStage.id} onchange={id=>navigate(id,'stage')} label="活动轮次" prefix="round" className="round-tabs"/>{/if}
      <div class="phase-heading"><div><h2>{stageName(selectedStage,event.stages)}</h2><span class="hint">{statusText(selectedStatus)}{selectedStage.status!=='ready'?' · '+new Date(selectedStage.deadline*1000).toLocaleString('zh-CN')+' 截止':''}</span></div>{#if selectedStage.id===event.current}<Button label="刷新状态" variant="text" disabled={busy} onclick={onRefresh}/>{/if}</div>
      {#if !writable}<div class="read-only-notice">{selectedStage.status==='ready'?'等待本轮开启。':event.status==='paused'&&selectedStage.id===event.current?'本轮已暂停，已提交记录保留。':selectedStage.status==='settled'?'本阶段已结束，仅供查看。':'本轮已截止，等待管理员确认。'}</div>{/if}
      {#if writable&&!ready}<Card variant="outlined" radius="l"><div class="participation-entry"><h3>参与活动</h3>{#if event.rules.identity==='code'}<label>参与码<input autocomplete="off" bind:value={code}/></label>{:else if event.rules.identity==='account'&&!auth?.user_id}<a href={'/login.html?redirect='+encodeURIComponent(location.pathname+location.search)}>登录后参与</a>{/if}<Button label="确认参与" disabled={busy} onclick={onParticipate}/></div></Card>{/if}
      {#if selectedStage.kind==='nomination'}
        {#if writable}<CatalogBrowser type={event.type==='moe'?'character':'work'} entries={event.entries} canNominate={ready} {writable} {busy} identity={event.rules.identity} onnominate={onNominate}/>{/if}
        <h3 class="subheading">已收录提名</h3><EntryPager items={event.entries.filter(x=>x.status==='active')} bind:visible={nominationPage} label={event.type==='moe'?'角色':'作品'}/>{#each nominationPage as x (x.id)}<div class="nomination-entry"><EntryImage entry={x} variant="list-thumb"/><div><strong>{x.title}</strong>{#if x.original&&x.original!==x.title}<small>{x.original}</small>{/if}{#if x.work}<small>{x.work}</small>{/if}<small>{x.sources?.map(s=>sourceName(s.provider)).join(' / ')||'管理员补充'}</small></div></div>{/each}
      {:else if event.type==='moe'&&view==='voting'}
        <div class="match-filter entry-filter"><input type="search" aria-label="搜索场次或角色" placeholder="搜索场次或角色" bind:value={matchQuery}/><select aria-label="场次状态" bind:value={matchFilter}><option value="all">全部场次</option><option value="pending">未提交</option><option value="submitted">已提交</option></select><span class="hint">{filteredMatches.length} 场</span></div>
        <div class="match-list">{#each filteredMatches as match (match.id)}<MatchBallot unit={match} label={unitName(selectedStage,match,event.stages)} {entries} values={matchValues(match)} {writable} {ready} {busy} settled={selectedStage.status==='settled'} onselect={id=>selectMatch(match,id)} onsubmit={()=>submitMatch(match)}/>{/each}</div>
        {#if !filteredMatches.length}<p class="hint">没有符合条件的场次。</p>{/if}
        {#if byes.length}<details class="bye-list"><summary>轮空 {byes.length} 项</summary>{#each byes as match}<div class="nomination-entry"><span class="hint">{unitName(selectedStage,match,event.stages)}</span><EntryImage entry={entries[match.entries[0]]} variant="list-thumb"/><strong>{name(match.entries[0])}</strong><small>轮空晋级</small></div>{/each}</details>{/if}
      {:else if selectedUnit}
        <SmoothTabs items={selectedStage.units.map(u=>({id:u.id,label:unitName(selectedStage,u,event.stages)+(u.ballot?' · 已提交':'')}))} value={selectedUnit.id} onchange={id=>navigate(id,'unit')} label={event.type==='moe'?'投票场次':'投票分组'} prefix="unit" className="unit-tabs"/>
        {#key selectedUnit.id}<div class="panel-enter unit-panel" use:contestMotion={{enabled:true,key:selectedUnit.id}}>
          <h3>{unitName(selectedStage,selectedUnit,event.stages)}</h3>
          {#if selectedStage.status==='settled'}
            <EntryPager items={(selectedUnit.results||[]).map(s=>({...entries[s.entry],score:s}))} bind:visible={historyPage} label="结果"/>{#each historyPage as item}{@const score=item.score}<div class="row"><span class="result-entry-name"><EntryImage entry={entries[score.entry]} variant="result-thumb"/>{score.position}. {name(score.entry)}</span><span>{scoreText(score,selectedUnit)}</span></div>{/each}
          {:else if selectedUnit.entries.length===1}<p>本场轮空，无需投票。</p><div class="row">{name(selectedUnit.entries[0])}</div>
          {:else}
            <p class="hint ballot-rule">{selectedUnit.score_mode?'请为本组全部条目评分（一至十分）。':['moe','medals'].includes(selectedStage.kind)?'本场选择一名。':`最多选择 ${selectedStage.rules.max_select} 项。`}{writable?' 截止前可修改提交。':''}</p>
            <EntryPager items={selectedUnit.entries.map(id=>entries[id]).filter(Boolean)} selected={Object.keys(values)} selectable={true} bind:visible={ballotPage} label={event.type==='moe'?'角色':'作品'}/>
            <div class="ballot-list" class:duel={['moe','medals'].includes(selectedStage.kind)}>
            {#each ballotPage as x (x.id)}{@const id=x.id}<div class="ballot-item" class:selected={!!values[id]}>
              <EntryImage entry={x} variant="ballot-image"/>
              <div class="ballot-copy"><div class="ballot-description"><strong>{x?.title||'未命名条目'}</strong><small class="ballot-work" aria-hidden={!(x?.work||(event.type==='twelve'&&x?.original!==x?.title&&x?.original))}>{x?.work||(event.type==='twelve'&&x?.original!==x?.title&&x?.original)||'\u00a0'}</small></div><div class="ballot-actions">
                {#if selectedUnit.score_mode}<label class="score-label">评分<select aria-label={(x?.title||'条目')+'评分'} disabled={!writable||!ready||busy} value={values[id]||''} onchange={e=>changeValue(id,Number(e.currentTarget.value))}><option value="">未评分</option>{#each Array.from({length:10},(_,j)=>j+1) as n}<option value={n}>{n}</option>{/each}</select></label>
                {:else if writable}<Button label={values[id]?'已选择':'选择'} variant={values[id]?'filled':'outlined'} disabled={!ready||busy} onclick={()=>toggle(id)}/>{:else if values[id]}<small>我的选择</small>{/if}
                {#if selectedUnit.tally}<small>{selectedUnit.score_mode?(selectedUnit.rating_counts[id]?(selectedUnit.tally[id]/selectedUnit.rating_counts[id]).toFixed(2):'—')+' 分':(selectedUnit.tally[id]||0)+' 票'}</small>{/if}
              </div></div></div>{/each}
            </div>
            {#if writable}<div class="actionbar sticky"><div class="ballot-progress"><strong>{selectedUnit.score_mode?`已评分 ${Object.keys(values).length} / ${selectedUnit.entries.length} 部`:`已选择 ${Object.keys(values).length} ${event.type==='moe'?'名':'部'} · 还可选择 ${Math.max(0,selectionLimit-Object.keys(values).length)} ${event.type==='moe'?'名':'部'}`}</strong><span>{selectedUnit.ballot?'已提交，可在截止前修改':'尚未提交'}</span></div><Button label="确认提交" disabled={busy||!ready} onclick={submit}/></div>{/if}
          {/if}
        </div>{/key}
      {/if}
    {/if}
   </div>{/key}
  </section>
  </div>
</main>
