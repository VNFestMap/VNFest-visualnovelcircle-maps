<script>
 import Button from './shirone/Button.svelte';
 import EntryImage from './EntryImage.svelte';
 import WorkDetailsDialog from './WorkDetailsDialog.svelte';
 let {unit,label,entries,values={},writable,ready,busy,onselect,onsubmit,settled=false}=$props();
 let detailItem=$state(null),detailOpen=$state(false);
 function showDetail(entry){
  if(!entry)return;
  detailItem=entry;
  detailOpen=true;
 }
</script>
<section class="match-ballot" id={'match-'+unit.id} aria-labelledby={'match-title-'+unit.id}>
 <div class="match-heading"><h3 id={'match-title-'+unit.id}>{label}</h3><span>{unit.entries.length===1?'轮空':unit.ballot?'已提交':'每场选择一名'}</span></div>
 <div class="ballot-list duel">
 {#each unit.entries as id}{@const entry=entries[id]}
  <div class="ballot-item" class:selected={!!values[id]}>
   <EntryImage entry={entry} variant="ballot-image"/>
   <div class="ballot-copy"><div class="ballot-description">
    {#if entry}<button type="button" class="ballot-title" title={entry.title} aria-label={'查看角色详情 · '+entry.title} onclick={()=>showDetail(entry)}>{entry.title}</button>{:else}<strong>条目不可用</strong>{/if}
    <small class="ballot-work" aria-hidden={!entry?.work}>{entry?.work||'\u00a0'}</small>
   </div><div class="ballot-actions">
    {#if writable&&unit.entries.length>1}<Button label={values[id]?'已选择':'选择'} variant={values[id]?'filled':'outlined'} disabled={!ready||busy} onclick={()=>onselect(id)}/>
    {:else if values[id]}<small>我的选择</small>{/if}
    {#if unit.tally}<small>{unit.tally[id]||0} 票</small>{:else if settled&&unit.results}<small>{unit.results.find(r=>r.entry===id)?.total||0} 票</small>{/if}
   </div></div>
  </div>
 {/each}
 </div>
 {#if writable&&unit.entries.length>1}<div class="match-submit"><span>{unit.ballot?'管理员截止前可修改提交。':Object.keys(values).length?'已选择，尚未提交。':'尚未选择。'}</span><Button label="确认提交" disabled={busy||!ready||!Object.keys(values).length} onclick={onsubmit}/></div>{/if}
</section>
<WorkDetailsDialog item={detailItem} bind:open={detailOpen}/>
<style>
 :global(.yq) .match-ballot{min-width:0;background:white;border:1px solid #e7e4e3;border-radius:14px;padding:12px}
 :global(.yq) .duel{gap:10px;margin-top:10px}
 :global(.yq) .duel .ballot-item{display:flex;flex-direction:column;min-width:0;gap:0;border-radius:10px;background:#fafafa}
 :global(.yq) .duel .selected{border-color:var(--festival);background:var(--festival-soft)}
 :global(.yq) .duel :global(.entry-media.ballot-image){height:clamp(125px,18dvh,190px);background:white}
 :global(.yq) .duel .ballot-copy{width:100%;padding:9px;gap:8px;display:flex;flex-direction:column;align-items:stretch;justify-content:space-between}
 :global(.yq) .ballot-description{overflow-wrap:anywhere}
 :global(.yq) .ballot-title{padding:0;border:0;background:none;color:inherit;font:inherit;font-weight:650;line-height:1.45;text-align:left;overflow-wrap:anywhere;cursor:pointer}
 :global(.yq) .ballot-title:hover,:global(.yq) .ballot-title:focus-visible{color:var(--festival-ink);text-decoration:underline;text-underline-offset:.2em}
 :global(.yq) .ballot-work{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;font-size:11px;line-height:1.45}
 :global(.yq) .ballot-actions :global(button){width:100%;border-radius:22px}
</style>
