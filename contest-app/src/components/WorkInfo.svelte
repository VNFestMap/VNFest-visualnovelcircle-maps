<script>
 import EntryImage from './EntryImage.svelte';
 import WorkDetailsDialog from './WorkDetailsDialog.svelte';
 let {entry,rank,children}=$props();
 let detailItem=$state(null),detailOpen=$state(false);
 const label=s=>(s.provider.startsWith('vndb')?'VNDB':'Bangumi')+' · '+s.id;
 function show(){
  detailItem=entry;
  detailOpen=true;
 }
</script>
<div class="work-info">
 {#if rank}<b>{String(rank).padStart(2,'0')}</b>{/if}
 <EntryImage {entry} variant="list-thumb" preview={false}/>
 <div class="work-copy">
  <button type="button" class="work-open" title={entry.title} aria-label={'查看详情 · '+entry.title} onclick={show}>{entry.title}</button>
  {#if entry.work && entry.sources?.[0]?.provider?.endsWith('character')}<small>{entry.work}</small>
  {:else if entry.sources?.length}<small>{entry.sources.map(label).join(' / ')}</small>
  {:else if entry.original && entry.original!==entry.title}<small>{entry.original}</small>{/if}
 </div>
</div>
{#if children}<div class="work-actions">{@render children()}</div>{/if}
<WorkDetailsDialog item={detailItem} bind:open={detailOpen}/>
