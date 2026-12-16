<script module>
 let nextID = 0;
</script>

<script>
 import {tick} from 'svelte';
 import EntryImage from './EntryImage.svelte';

 let {item=null,open=$bindable(false)}=$props();
 let dialog,current=$state(null),activeSource=$state(null),loading=$state(false),error=$state('');
 let request,serial=0,lastKey='',lastBase=null,lastWasOpen=false,body;
 const uid=++nextID;
 const headingID='work-details-title-'+uid;
 const providerName=value=>value?.startsWith('bangumi')?'Bangumi':'VNDB';
 const keyOf=value=>value?(value.id||'')+'|'+(value.sources||[]).map(s=>s.provider+':'+s.id).join(','):'';
 const sourceLabel=value=>value?providerName(value.provider)+' · '+value.id:'';
 const workProvider=work=>work?.id?.startsWith('v')?'VNDB':'Bangumi';
 let fields=$derived(current?.fields?.length?current.fields:fallbackFields(current));
 let sourceLink=$derived(sourceURL(activeSource));

 function fallbackFields(value){
  const out=[];
  if(!value)return out;
  if(value.released)out.push({label:activeSource?.provider?.startsWith('vndb')?'首次发行':'发行日期',value:value.released});
  if(value.developers?.length)out.push({label:'开发',value:value.developers.join(' / ')});
  return out;
 }
 function sourceURL(source){
  if(!source)return '';
  if(source.url)return source.url;
  if(source.provider==='bangumi_character')return 'https://bgm.tv/character/'+source.id;
  if(source.provider?.startsWith('bangumi'))return 'https://bgm.tv/subject/'+source.id;
  return 'https://vndb.org/'+source.id;
 }
 function cancel(){
  request?.abort();
  request=null;
  serial+=1;
 }
 async function loadDetail(base,preferred=null){
  cancel();
  lastBase=base;
  activeSource=preferred||base?.sources?.[0]||null;
  current=base?{...base}:null;
  loading=Boolean(activeSource);
  error='';
  await tick();
  if(body)body.scrollTop=0;
  if(!base||!activeSource){
   loading=false;
   return;
  }
  const ticket=serial;
  const controller=request=new AbortController();
  try{
   const response=await fetch(`/api/contests/v1/catalog/entries/${encodeURIComponent(activeSource.provider)}/${encodeURIComponent(activeSource.id)}`,{signal:controller.signal,credentials:'same-origin'});
   const payload=await response.json();
   if(ticket!==serial||controller.signal.aborted)return;
   if(!response.ok||!payload.success)throw new Error(payload.message||'详情暂时不可用');
   current={...base,...payload.data};
  }catch(cause){
   if(cause.name==='AbortError'||ticket!==serial)return;
   error='暂时无法读取来源详情，已显示收录信息。';
  }finally{
   if(ticket===serial)loading=false;
  }
 }
 async function openDialog(){
  await tick();
  if(!open||!item||!dialog)return;
  if(!dialog.open)dialog.showModal();
  await tick();
  if(body)body.scrollTop=0;
 }
 function close(){
  if(dialog?.open)dialog.close();
  else open=false;
 }
 function onclose(){
  if(dialog?.open)return;
  cancel();
  open=false;
 }
 async function switchSource(source){
  if(activeSource?.provider===source.provider&&activeSource?.id===source.id)return;
  await loadDetail(lastBase||item,source);
 }
 $effect(()=>{
  const shouldOpen=Boolean(open&&item);
  const key=keyOf(item);
  if(!shouldOpen){
   if(dialog?.open)dialog.close();
   if(lastWasOpen)cancel();
   lastWasOpen=false;
   return;
  }
  if(!lastWasOpen||key!==lastKey){
   lastKey=key;
   lastWasOpen=true;
   void loadDetail(item,item.sources?.[0]||null);
   void openDialog();
  }
 });
</script>

{#if item}
 <dialog class="work-details-dialog" bind:this={dialog} aria-labelledby={headingID} onclose={onclose} onclick={event=>{if(event.target===dialog)close()}}>
  <header class="work-details-header">
   <span class="work-details-source">{sourceLabel(activeSource||current?.sources?.[0])}</span>
   <button type="button" class="work-details-close" aria-label="关闭条目详情" onclick={close}>×</button>
  </header>
  <div class="work-details-body" bind:this={body}>
   {#if current}
    <div class="work-details-intro">
     <div class="work-details-cover"><EntryImage entry={current} variant="detail-cover" preview={false}/></div>
     <div class="work-details-heading">
      <h2 id={headingID}>{current.title}</h2>
      {#if current.original&&current.original!==current.title}<p class="work-details-original">{current.original}</p>{/if}
      {#if current.sources?.length>1}
       <div class="work-details-sources" role="group" aria-label="来源条目">
        {#each current.sources as source (source.provider+':'+source.id)}
         <button type="button" aria-pressed={activeSource?.provider===source.provider&&activeSource?.id===source.id} onclick={()=>switchSource(source)}>{sourceLabel(source)}</button>
        {/each}
       </div>
      {/if}
      {#if fields.length}
       <dl class="work-details-fields">
        {#each fields as field (field.label+'|'+field.value)}
         <div><dt>{field.label}</dt><dd>{field.value}</dd></div>
        {/each}
       </dl>
      {/if}
      {#if current.aliases?.length}
       <p class="work-details-aliases"><span>别名</span>{current.aliases.join(' / ')}</p>
      {/if}
     </div>
    </div>
    {#if loading}<p class="work-details-status" role="status">正在读取条目详情…</p>{/if}
    {#if error}
     <div class="work-details-status is-error" role="status">
      <span>{error}</span>
      <button type="button" class="work-details-retry" onclick={()=>loadDetail(lastBase||item,activeSource)}>重试</button>
     </div>
    {/if}
    {#if current.summary}
     <section class="work-details-summary">
      <h3>{activeSource?.provider?.endsWith('character')?'角色简介':'作品简介'}</h3>
      <p>{current.summary}</p>
     </section>
    {:else if !loading&&!error&&current.fields?.length}
     <p class="work-details-status">来源暂未提供更多资料。</p>
    {/if}
    {#if current.works?.length}
     <section class="work-details-related">
      <h3>关联作品</h3>
      <div class="work-details-work-list">
       {#each current.works as work (work.id+'|'+work.url)}
        <a href={work.url} target="_blank" rel="noreferrer"><span>{work.title}</span><small>{workProvider(work)} ↗</small></a>
       {/each}
      </div>
     </section>
    {/if}
   {:else}
    <p class="work-details-status" role="status">正在读取条目详情…</p>
   {/if}
  </div>
  <footer class="work-details-footer">
   {#if sourceLink}
    <a class="work-details-link" href={sourceLink} target="_blank" rel="noreferrer">在 {providerName(activeSource?.provider)} 查看 ↗</a>
   {/if}
  </footer>
 </dialog>
{/if}
