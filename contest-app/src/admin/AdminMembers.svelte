<script>
  import EntryImage from '../components/EntryImage.svelte';
  import AdminModal from './AdminModal.svelte';
  import {formatDateTime} from './adminModel.js';
  import {stageName,phaseFor,statusText} from '../presentation.js';

  let {eventData,api,revision}=$props();
  let members=$state([]), loading=$state(true), error=$state('');
  let query=$state(''), scope=$state('all'), filter=$state('all'), limit=$state(20), selected=$state(null);
  const entries=$derived(new Map(eventData.entries.map(entry=>[entry.id,entry])));
  const account=$derived(eventData.rules.identity==='account');
  const stages=$derived(eventData.stages || []);
  const phases=$derived([
    {key:'nomination',label:'提名'},
    {key:'qualify',label:'海选'},
    ...(eventData.rules.module==='direct'?[]:[{key:'voting',label:'正式投票'}])
  ].map(phase=>({...phase,rounds:stages.filter(stage=>phaseFor(stage,stages)===phase.key && stage.kind!=='runoff' && stage.status!=='ready')})));

  $effect(()=>{
    const id=eventData.id,version=eventData.version;
    revision;
    let active=true;
    selected=null;
    loading=true;
    error='';
    api('events/'+encodeURIComponent(id)+'/members').then(report=>{
      if(!active)return;
      if(report.version!==version)throw Error('活动数据已更新，请点击上方刷新。');
      members=report.members;
    }).catch(failure=>{if(active)error=failure.message}).finally(()=>{if(active)loading=false});
    return ()=>{active=false};
  });
  function participated(person){
    return person.nominations.length>0 || Object.keys(person.rounds).length>0;
  }
  function progress(person,phase){
    if(!phase.rounds.length)return '未开启';
    if(phase.key==='nomination')return person.nominations.length?person.nominations.length+(eventData.type==='moe'?' 名':' 部'):'未提名';
    const total=phase.rounds.reduce((sum,round)=>sum+required(round),0);
    const done=phase.rounds.reduce((sum,round)=>sum+(person.rounds[round.id]?.submitted||0),0);
    return !done?'未提交':done===total?'已提交':done+'/'+total+(eventData.type==='moe'&&phase.key==='voting'?' 场':' 组');
  }
  function required(stage){
    return (stage.units||[]).filter(unit=>unit.entries.length>1).length;
  }
  const roster=$derived(members.filter(person=>scope==='all'||person.local===(scope==='local')));
  const stats=$derived([{key:'active',label:'已参与',count:roster.filter(participated).length},
    ...phases.map(phase=>({key:phase.key,label:phase.label,waiting:!phase.rounds.length,
      count:roster.filter(person=>phase.key==='nomination'?person.nominations.length:progress(person,phase)==='已提交').length}))]);
  const results=$derived(roster.filter(person=>{
    if(![person.name,person.username,...person.nominations].join(' ').toLowerCase().includes(query.trim().toLowerCase()))return false;
    if(filter==='all')return true;
    if(filter==='partial')return phases.some(phase=>progress(person,phase).includes('/'));
    if(filter==='inactive')return !participated(person);
    if(filter==='active')return participated(person);
    const phase=phases.find(item=>item.key===filter);
    return phase?.key==='nomination'?!person.nominations.length:phase && progress(person,phase)!=='已提交';
  }));
  $effect(()=>{query;scope;filter;limit=20});
</script>

<section class="ad-panel members">
  <header class="ad-panel-head"><div><h2>成员详情</h2>
    <p>{account?'统计本会有效成员及参加本活动的其他用户。':'按参与身份统计。'}提名按有效条目计算，投票完成率按已开放的全部常规场次计算，加赛单列。</p>
  </div></header>
  {#if loading}<p role="status">正在读取参与记录…</p>
  {:else if error}<p role="alert">{error}</p>
  {:else}
    <div class="metrics">
      {#each stats as item}
        <div><span>{item.label}{item.key==='qualify'||item.key==='voting'?'完成':''}</span>
          <strong>{item.waiting?'未开启':item.count+' 人'}</strong>
          <div class="track"><div style:width={(item.waiting||!roster.length?0:item.count/roster.length*100)+'%'}></div></div>
          <small>{item.waiting||!roster.length?'—':Math.round(item.count/roster.length*100)+'% · 共 '+roster.length+' 人'}</small>
        </div>
      {/each}
    </div>
    <div class="filters">
      <input type="search" bind:value={query} placeholder="搜索昵称、用户名或提名" aria-label="搜索成员"/>
      {#if account}<select aria-label="成员范围" bind:value={scope}><option value="all">全部人员</option><option value="local">本会成员</option><option value="other">其他参与者</option></select>{/if}
      <select aria-label="参与进度" bind:value={filter}>
        <option value="all">全部进度</option><option value="active">已参与</option><option value="partial">部分提交</option>
        {#if account}<option value="inactive">未参与</option>{/if}
        {#each phases as phase}
          {#if phase.rounds.length}<option value={phase.key}>{phase.key==='nomination'?'未提名':phase.label+'未完成'}</option>{/if}
        {/each}
      </select>
    </div>
    <div class="summary"><span role="status">符合条件 {results.length} / {roster.length} 人</span>
      {#if query || filter!=='all' || scope!=='all'}
        <button class="ad-btn ad-btn-small" onclick={()=>{query='';filter='all';scope='all'}}>清空筛选</button>
      {/if}
    </div>
    <div class="list" class:direct={phases.length===2}>
      <div class="row-head"><span>成员</span>{#each phases as phase}<span>{phase.label}</span>{/each}<span>最近投票</span></div>
      {#each results.slice(0,limit) as person}
        <button type="button" class="member" onclick={()=>selected=person}>
          <span class="identity"><strong>{person.name}</strong>
            <small>{person.username?'@'+person.username+' · ':''}{person.local?'本会成员':account?'其他参与者':'匿名参与'}</small>
          </span>
          {#each phases as phase}
            {@const label=progress(person,phase)}
            <span class="phase" class:done={label==='已提交'||label.endsWith('部')||label.endsWith('名')}><em>{phase.label}</em>{label}</span>
          {/each}
          <span class="last">{person.last?formatDateTime(person.last):'—'}</span><span class="arrow" aria-hidden="true">›</span>
        </button>
      {:else}<p class="ad-empty">暂无符合条件的成员</p>{/each}
    </div>
    {#if results.length>limit}<button type="button" class="ad-btn" onclick={()=>limit+=20}>加载更多</button>{/if}
  {/if}
</section>
<AdminModal open={!!selected} title={selected?.name||'成员详情'} onClose={()=>selected=null}>
  {#if selected}
    <p>{selected.username?'@'+selected.username+' · ':''}{selected.local?'本会成员':account?'其他参与者':'匿名参与'}</p>
    <h3>有效提名 · {selected.nominations.length} {eventData.type==='moe'?'名':'部'}</h3>
    <div class="choices">
    {#each selected.nominations as title,i}
      {@const entry=entries.get(selected.nomination_ids?.[i])}
      <div class="work">
        {#if entry}<EntryImage {entry} variant="list-thumb" preview={false}/>{/if}
        <span>{title}<small>{entry?.work||''}</small></span>
      </div>{:else}<p>暂无有效提名</p>{/each}</div>
    <h3>投票记录</h3>
    {#each stages.filter(stage=>stage.kind!=='nomination') as stage}
      {@const record=selected.rounds[stage.id]}
      <div class="record"><strong>{stageName(stage,stages)}</strong>
        <span>{stage.status==='ready'?'待开启':!record?'未提交':stage.kind==='final'&&stage.rules?.module==='tier'?'四组已提交':required(stage)===1?'已提交':record.submitted+' / '+required(stage)+(eventData.type==='moe'&&stage.kind!=='qualify'?' 场已提交':' 组已提交')}</span>
        <small>{statusText(stage.status)}{record?.last?' · 最近提交 '+formatDateTime(record.last,true):''}</small>
      </div>
    {:else}<p>尚未生成投票轮次</p>{/each}
  {/if}
</AdminModal>

<style>
  .summary,.work{display:flex;align-items:center;gap:10px}
  .summary{justify-content:space-between;font-size:13px;color:#666}
  .choices{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(210px,100%),1fr));gap:0 12px}
  .work small{display:block;color:#666}
  .work :global(.entry-media){width:40px;height:52px;flex:none}
  .metrics,.filters,.row-head,.members button.member,.record{display:grid;gap:12px;align-items:center}
  .metrics{grid-template-columns:repeat(auto-fit,minmax(135px,1fr))}
  .metrics>div{padding:14px;background:#fff;border:1px solid #e8e4e2;border-radius:12px;font-size:13px}
  .metrics strong{display:block;font-size:21px;margin:5px 0}
  .track{height:4px;background:#eee;border-radius:4px;overflow:hidden;margin-bottom:6px}
  .track div{background:var(--festival);height:100%}
  .filters{grid-template-columns:1fr auto auto;margin:20px 0 10px}
  .list{--columns:minmax(140px,1.6fr) repeat(3,1fr) 136px 10px;margin:8px 0 14px;background:white;border:1px solid #e8e4e2;border-radius:12px;overflow:hidden}
  .direct{--columns:minmax(140px,1.6fr) repeat(2,1fr) 136px 10px}
  .row-head,.members button.member{grid-template-columns:var(--columns);width:100%;text-align:left;padding:12px 16px;font-size:13px}
  .row-head{background:#f7f6f5;color:#646464}
  .members button.member{border-top:1px solid #eee}
  .members button.member:hover,.members button.member:focus-visible{background:var(--festival-soft)}
  .identity,.work{overflow-wrap:anywhere}
  .phase em{display:none}
  .phase,.last{color:#737373;font-size:12px}
  .done,.arrow{color:var(--festival-ink);font-weight:600}
  .arrow{font-size:19px}
  .record{grid-template-columns:1fr auto;gap:4px}
  .record small{grid-column:1/-1}
  .record,.work{padding:9px 0;border-bottom:1px solid #eee}
  :global(.ad-modal-body) h3{margin:18px 0 6px}
  @media(max-width:900px){
    .metrics{grid-template-columns:repeat(2,1fr);gap:8px}
    .metrics>div{padding:10px}
    .filters{grid-template-columns:1fr 1fr;gap:8px}
    .filters input,.identity{grid-column:1/-1}
    .row-head,.last{display:none}
    .members button.member{position:relative;grid-template-columns:repeat(3,1fr);gap:8px;padding:12px}
    .identity{padding-right:24px}
    .phase em{display:block;color:#666;font-style:normal;font-weight:400}
    .arrow{position:absolute;right:14px;top:12px}
  }
</style>
