<script>
 import Button from './shirone/Button.svelte';
 import EntryImage from './EntryImage.svelte';
 let {unit,label,entries,values={},writable,ready,busy,onselect,onsubmit,settled=false}=$props();
</script>
<section class="match-ballot" id={'match-'+unit.id} aria-labelledby={'match-title-'+unit.id}>
 <div class="match-heading"><h3 id={'match-title-'+unit.id}>{label}</h3><span>{unit.entries.length===1?'轮空':unit.ballot?'已提交':'每场选择一名'}</span></div>
 <div class="ballot-list duel">
 {#each unit.entries as id}{@const entry=entries[id]}
  <div class="ballot-item" class:selected={!!values[id]}>
   <EntryImage entry={entry} variant="ballot-image"/>
   <div class="ballot-copy"><div class="ballot-description"><strong>{entry?.title||'条目不可用'}</strong><small class="ballot-work" aria-hidden={!entry?.work}>{entry?.work||'\u00a0'}</small></div><div class="ballot-actions">
    {#if writable&&unit.entries.length>1}<Button label={values[id]?'已选择':'选择'} variant={values[id]?'filled':'outlined'} disabled={!ready||busy} onclick={()=>onselect(id)}/>
    {:else if values[id]}<small>我的选择</small>{/if}
    {#if unit.tally}<small>{unit.tally[id]||0} 票</small>{:else if settled&&unit.results}<small>{unit.results.find(r=>r.entry===id)?.total||0} 票</small>{/if}
   </div></div>
  </div>
 {/each}
 </div>
 {#if writable&&unit.entries.length>1}<div class="match-submit"><span>{unit.ballot?'截止前可修改提交。':Object.keys(values).length?'已选择，尚未提交。':'尚未选择。'}</span><Button label="确认提交" disabled={busy||!ready||!Object.keys(values).length} onclick={onsubmit}/></div>{/if}
</section>
