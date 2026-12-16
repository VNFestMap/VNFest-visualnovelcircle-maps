<script>
 import Button from './shirone/Button.svelte';
 import WorkInfo from './WorkInfo.svelte';

 let {unit,label,entries,values={},writable=false,ready=false,busy=false,settled=false,onselect,onsubmit}=$props();
 let chosen=$derived(Object.keys(values||{}));
 let ranked=$derived([...(unit.results||[])].sort((a,b)=>(a.position||0)-(b.position||0)));
 let order=$derived(settled&&ranked.length
  ? ranked.slice(0,unit.take||ranked.length).map(item=>item.entry)
  : (unit.entries||[]));
 let resultMap=$derived(new Map(ranked.map(item=>[item.entry,item])));
 let rule=$derived(unit.start_rank
  ? `从 ${(unit.entries||[]).length} 名角色中每票选择一名，按总票数确定第 ${unit.start_rank}–${unit.start_rank+unit.take-1} 名。`
  : `每票选择一名角色，按总票数决出 ${unit.take} 个名次。`);
 let stateText=$derived(settled?'已结算':unit.ballot?'已提交':writable?'排位投票':'暂未开放');
 function place(index){return unit.start_rank?unit.start_rank+index:index+1}
</script>

<section class="match-ballot placement-ballot" id={'placement-'+unit.id} aria-labelledby={'placement-title-'+unit.id}>
 <div class="match-heading">
  <h3 id={'placement-title-'+unit.id}>{label}</h3>
  <span>{stateText}</span>
 </div>
 {#if !settled}<p class="ballot-rule placement-rule">{rule}</p>{/if}
 <div class="work-grid placement-grid">
  {#each order as id,index (id)}
   {@const entry=entries[id]}
   {@const result=resultMap.get(id)}
   <div class="work-tile placement-tile" class:selected={!!values?.[id]} class:is-qualified={settled&&result&&result.position<=unit.take}>
    {#if settled}<span class="placement-rank" aria-label={'第 '+place(index)+' 名'}>{place(index)}</span>{/if}
    <WorkInfo entry={entry||{title:'角色不可用'}}>
     {#if settled&&result}
      <strong>{result.total} 票</strong>
     {:else if writable}
      <button class="work-pick" type="button" aria-label={'选择 '+(entry?.title||'角色')} aria-pressed={!!values?.[id]} disabled={!ready||busy} onclick={()=>onselect?.(id)}>{values?.[id]?'✓':'+'}</button>
     {:else if values?.[id]}
      <small>已选</small>
     {/if}
    </WorkInfo>
   </div>
  {/each}
 </div>
 {#if writable&&!settled}
  <div class="match-submit">
   <span>{unit.ballot?'管理员截止前可修改提交。':chosen.length?'已选择，尚未提交。':'尚未选择。'}</span>
   <Button label="确认提交" disabled={busy||!ready||!chosen.length} onclick={onsubmit}/>
  </div>
 {/if}
</section>

<style>
 :global(.yq) .placement-ballot{min-width:0;background:white;border:1px solid #e7e4e3;border-radius:14px;padding:12px}
 :global(.yq) .placement-ballot .match-heading h3{font-size:15px;margin:0}
 :global(.yq) .placement-ballot .match-heading>span{font-size:11px;color:#777}
 :global(.yq) .placement-ballot .placement-rule{margin:7px 0 0;font-size:12px;color:#666}
 :global(.yq) .placement-ballot .placement-grid{margin:10px 0 0}
 :global(.yq) .placement-ballot .placement-tile{padding-left:8px;gap:8px}
 :global(.yq) .placement-ballot .placement-rank{position:relative;z-index:2;flex:none;display:grid;place-items:center;min-width:24px;height:24px;border-radius:7px;background:#f0efee;color:#777;font-size:11px;font-weight:700;font-variant-numeric:tabular-nums;pointer-events:none}
 :global(.yq) .placement-ballot .placement-tile.is-qualified{background:var(--festival-soft);border-color:color-mix(in srgb,var(--festival) 38%,#e5dfde)}
 :global(.yq) .placement-ballot .placement-tile.is-qualified .placement-rank{background:var(--festival-ink);color:white}
 :global(.yq) .placement-ballot .match-submit{margin-top:10px}
 @media(max-width:600px){
  :global(.yq) .placement-ballot{padding:11px}
 }
</style>
