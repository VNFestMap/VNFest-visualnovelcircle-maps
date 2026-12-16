<script>
 import {onMount,tick} from 'svelte';
 import EntryImage from './EntryImage.svelte';
 import WorkDetailsDialog from './WorkDetailsDialog.svelte';
 import {readableError} from '../presentation.js';
 import {renderNominationPoster} from '../nomination-export.js';
 import {posterFileName,resolveContestTemplate} from '../contest-template.js';

 let {
  character=false,
  entries=[],
  mineIDs=[],
  limit=12,
  minimum=3,
  canNominate=false,
  writable=true,
  ready=true,
  busy=false,
  identity='account',
  accountName='',
  template=null,
  eventTitle='',
  onnominate,
  onwithdraw
 }=$props();

 let query=$state(''),keyword=$state(''),filter=$state('all');
 let items=$state([]),loading=$state(false),error=$state(''),statuses=$state({}),page=$state(1),hasMore=$state(false);
 let localBusy=$state(''),nominationError=$state(''),syncState=$state('saved'),syncTimer;
 let detailItem=$state(null),detailOpen=$state(false);
 let sheetDialog,posterDialog;
 let posterOpen=$state(false),posterState=$state('idle'),posterURL=$state(''),posterError=$state(''),posterTarget='';
 let controller,posterController,searchSequence=0,posterSequence=0;
 let posterTemplate=$derived(template||resolveContestTemplate({title:eventTitle}));

 const providers=['bangumi','vndb'];
 const failureLabels={
  rate_limited:'请求较多，请稍后重试。',
  timeout:'来源请求超时。',
  parse_error:'来源响应暂时无法读取。',
  upstream_error:'来源暂时不可用。'
 };
 const itemKey=item=>(item?.sources?.[0]?.provider||'')+':'+(item?.sources?.[0]?.id||item?.id||'');
 const sameSource=(entry,item)=>Boolean(item?.sources?.some(source=>entry?.sources?.some(existing=>existing.provider===source.provider&&existing.id===source.id)));
 const matchingEntry=item=>entries.find(entry=>entry.status==='active'&&sameSource(entry,item))||entries.find(entry=>sameSource(entry,item));
 const isCollected=item=>Boolean(matchingEntry(item));
 const isExcluded=item=>{const entry=matchingEntry(item);return Boolean(entry)&&entry.status!=='active'};
 const isMine=item=>{const entry=entries.find(entry=>entry.status==='active'&&sameSource(entry,item));return Boolean(entry)&&mineIDs.includes(entry.id)};
 const canJoinExisting=item=>isCollected(item)&&!isMine(item)&&!isExcluded(item);
 const isPossibleDuplicate=item=>!isCollected(item)&&entries.some(entry=>entry.status==='active'&&entry.title.trim().toLocaleLowerCase()===String(item.title||'').trim().toLocaleLowerCase());
 let mine=$derived(entries.filter(entry=>entry.status==='active'&&mineIDs.includes(entry.id)));
 let atLimit=$derived(mine.length>=limit);
 let selectedCount=$derived(mine.length);
 let remaining=$derived(Math.max(0,minimum-mine.length));
 let syncText=$derived(syncState==='pending'?'正在同步名单…':syncState==='error'?'保存失败，请重试':'已同步保存');
 let searchMessage=$derived.by(()=>{
  if(loading)return `正在搜索「${keyword}」…`;
  if(error)return error;
  if(!keyword)return '';
  const warnings=Object.entries(statuses)
   .filter(([,state])=>failureLabels[state])
   .map(([provider,state])=>`${provider==='bangumi'?'Bangumi':'VNDB'}：${failureLabels[state]}`);
  const suffix=warnings.length?` ${warnings.join(' ')}`:'';
  if(items.length)return `「${keyword}」找到 ${items.length} ${character?'名角色':'部作品'}。${suffix}`;
  if(warnings.length&&!statuses.bangumi?.match(/^ok|empty$/)&&!statuses.vndb?.match(/^ok|empty$/))return warnings.join(' ');
  return `没有找到「${keyword}」，可以尝试原名或别名。${suffix}`;
 });

 function sourceName(item){
  const provider=item?.sources?.[0]?.provider||'';
  return provider.startsWith('bangumi')?'Bangumi':'VNDB';
 }
 function sourceLabel(item){
  const source=item?.sources?.[0];
  if(character&&item.work)return item.work;
  return source?`${sourceName(item)} · ${source.id}`:'来源条目';
 }
 function stateLabel(item){
  if(isMine(item))return '已在我的提名名单中';
  if(isExcluded(item))return '当前不可提名';
  if(atLimit)return '提名名额已满';
  if(canJoinExisting(item))return '已有提名，可加入你的名单';
  if(isPossibleDuplicate(item))return '可能重复，请核对来源';
  return '';
 }
 function actionLabel(item){
  if(isMine(item))return '已加入';
  if(isExcluded(item))return '不可提名';
  if(atLimit)return '名额已满';
  return '加入名单';
 }
 function isUnavailable(item){
  return isMine(item)||isExcluded(item)||atLimit;
 }
 async function search(append=false){
  const term=append?keyword:query.trim();
  if(!term)return;
  const nextPage=append?page+1:1;
  controller?.abort();
  const ticket=++searchSequence;
  controller=new AbortController();
  if(!append){
   keyword=term;
   page=1;
   items=[];
   statuses={};
   hasMore=false;
  }
  loading=true;
  error='';
  try{
   const params=new URLSearchParams({type:character?'character':'work',keyword:term,page:String(nextPage)});
   if(filter!=='all')params.set('provider',filter);
   const response=await fetch('/api/contests/v1/catalog/search?'+params,{signal:controller.signal,credentials:'same-origin'});
   const payload=await response.json();
   if(ticket!==searchSequence)return;
   if(!response.ok||!payload.success){const failure=new Error(payload.message||'搜索未完成');failure.code=payload.code;throw failure}
   const data=payload.data||{};
   const merged=append?[...items,...(data.items||[])]:data.items||[];
   items=[...new Map(merged.map(item=>[itemKey(item),item])).values()];
   statuses=data.sources||{};
   page=nextPage;
   const pages=data.pagination||{};
   hasMore=filter==='all'
    ?Object.values(pages).some(entry=>entry?.has_more)
    :Boolean(pages[filter]?.has_more);
  }catch(failure){
   if(failure.name==='AbortError'||ticket!==searchSequence)return;
   error=readableError(failure);
   if(!append)items=[];
  }finally{
   if(ticket===searchSequence)loading=false;
  }
 }
 function setFilter(next){
  filter=next;
  if(keyword&&keyword===query.trim())void search(false);
 }
 async function submitSearch(event){
  event.preventDefault();
  const term=query.trim();
  if(!term)return;
  event.currentTarget.querySelector('input[type="search"]')?.blur();
  await search(false);
 }
 function markSync(state){
  syncState=state;
  clearTimeout(syncTimer);
  if(state==='saved')syncTimer=setTimeout(()=>{if(!localBusy)syncState='saved'},4000);
 }
 async function nominate(item){
  if(!writable||busy||localBusy||isUnavailable(item)||!canNominate)return;
  localBusy=itemKey(item);
  nominationError='';
  syncState='pending';
  try{
   const ok=await onnominate?.(item);
   if(ok){markSync('saved')}
   else{
    syncState='error';
    nominationError='提名名单未同步，请检查提示后重试。';
   }
  }catch(failure){
   syncState='error';
   nominationError=readableError(failure);
  }finally{
   localBusy='';
  }
 }
 async function removeWork(entry){
  if(!writable||busy||localBusy||!onwithdraw)return;
  localBusy=entry.id;
  nominationError='';
  syncState='pending';
  try{
   const ok=await onwithdraw(entry);
   if(ok){markSync('saved')}
   else{
    syncState='error';
    nominationError='未完成移除，请检查提示后重试。';
   }
  }catch(failure){
   syncState='error';
   nominationError=readableError(failure);
  }finally{
   localBusy='';
  }
 }
 function showDetail(item){
  if(sheetDialog?.open)sheetDialog.close();
  detailItem=item;
  detailOpen=true;
 }
 function openSheet(){
  if(!sheetDialog?.open)sheetDialog?.showModal();
 }
 function closeSheet(){
  if(sheetDialog?.open)sheetDialog.close();
 }
 async function openPosterPreview(){
  if(mine.length<minimum||!writable)return;
  if(sheetDialog?.open)sheetDialog.close();
  posterController?.abort();
  posterSequence++;
  const ticket=posterSequence;
  posterOpen=true;
  posterState='loading';
  posterError='';
  posterTarget='';
  if(posterURL){URL.revokeObjectURL(posterURL);posterURL=''}
  await tick();
  if(posterDialog&&!posterDialog.open)posterDialog.showModal();
  const active=new AbortController();
  posterController=active;
  try{
   const {blob}=await renderNominationPoster(mine,accountName,posterTemplate,active.signal);
   if(active.signal.aborted||ticket!==posterSequence)return;
   posterURL=URL.createObjectURL(blob);
   posterTarget=posterFileName(posterTemplate,accountName);
   posterState='ready';
  }catch(failure){
   if(failure.name==='AbortError'||ticket!==posterSequence)return;
   posterState='error';
   posterError='暂时无法生成海报预览，请稍后重试。';
  }
 }
 function finishPosterClose(){
  posterController?.abort();
  posterController=null;
  posterSequence++;
  posterOpen=false;
  posterState='idle';
  posterError='';
  posterTarget='';
  if(posterURL){URL.revokeObjectURL(posterURL);posterURL=''}
 }
 function closePoster(){
  if(posterDialog?.open)posterDialog.close();
  else finishPosterClose();
 }
 onMount(()=>()=>{
  controller?.abort();
  posterController?.abort();
  clearTimeout(syncTimer);
  if(posterURL)URL.revokeObjectURL(posterURL);
 });
</script>

{#snippet selectionBody()}
 <header class="selected-heading">
  <h2>提名名单</h2>
  <div class="selected-total"><strong>{selectedCount}</strong><span> / {limit} {character?'名':'部'}</span></div>
 </header>
 <div class="selection-feedback">
  <div class="selection-meter" style:grid-template-columns={`repeat(${Math.min(limit, 20)}, minmax(0, 1fr))`} aria-hidden="true">
   {#each Array.from({length:limit}) as _,index}
    <span class:filled={index<selectedCount}></span>
   {/each}
  </div>
  {#if writable&&selectedCount>0&&remaining>0}
   <p class="selection-hint">再选 {remaining} {character?'名':'部'}即可达到最低提名数量。</p>
  {:else if writable&&selectedCount>=minimum}
   <p class="selection-hint is-ready">已达到最低提名数量，管理员截止前仍可调整。</p>
  {:else if !writable&&selectedCount}
   <p class="selection-hint">本次共提名 {selectedCount} {character?'名角色':'部作品'}。</p>
  {/if}
  <div class="draft-sync-row">
   <p class="draft-sync" data-state={syncState} role="status">{syncText}</p>
  </div>
  {#if nominationError}<p class="draft-error" role="alert">{nominationError}</p>{/if}
 </div>
 <div class="selection-content">
  {#if mine.length}
   <ul class="work-list selection-list">
    {#each mine as entry (entry.id)}
     <li class="work-card" class:has-work-details={true}>
      <div class="work-cover"><EntryImage entry={entry} variant="list-thumb" preview={false}/></div>
      <div class="work-copy">
       <h3 class="work-title"><button type="button" class="work-details-trigger" title={entry.title} onclick={()=>showDetail(entry)}>{entry.title}</button></h3>
       <span class="work-source">{sourceLabel(entry)}</span>
      </div>
      {#if writable}
       <button type="button" class="button outline compact remove-work" disabled={busy||localBusy===entry.id} aria-label={'从提名名单移除 · '+entry.title} onclick={()=>removeWork(entry)}>{localBusy===entry.id?'移除中':'移除'}</button>
      {/if}
     </li>
    {/each}
   </ul>
  {:else}
   <p class="selection-empty">名单还是空的。<br/>{writable?'搜索后点击「加入名单」。':'本次没有提名。'}</p>
  {/if}
 </div>
 <footer class="selection-footer">
  <p>名单自动保存。选满 {minimum} {character?'名':'部'}后可导出分享图。</p>
  <button type="button" class="button nomination-export" disabled={!writable||mine.length<minimum||busy} onclick={openPosterPreview}>导出 PNG <span aria-hidden="true">↗</span></button>
 </footer>
{/snippet}

<section class="nomination-workspace" aria-label={character?'角色提名':'作品提名'}>
 <div class="nomination-layout">
  <div class="nomination-discovery">
   <form class="search-form" role="search" aria-label={character?'搜索角色':'搜索作品'} onsubmit={submitSearch}>
    <label for="catalog-keyword">{character?'搜索角色':'搜索作品'}</label>
    <div class="search-entry">
     <input id="catalog-keyword" name="q" type="search" enterkeyhint="search" maxlength="120" autocomplete="off" placeholder={character?'输入角色名或别名':'输入作品名或别名'} bind:value={query}/>
     <button class="button" type="submit" disabled={!query.trim()||loading}>搜索 <span aria-hidden="true">↗</span></button>
    </div>
    <fieldset class="source-filter">
     <legend>搜索来源</legend>
     {#each [{id:'all',label:'全部来源'},{id:'bangumi',label:'Bangumi'},{id:'vndb',label:'VNDB'}] as source}
      <label>
       <input type="radio" name="source" value={source.id} checked={filter===source.id} onchange={()=>setFilter(source.id)}/>
       <span>{source.label}</span>
      </label>
     {/each}
    </fieldset>
   </form>
   <p class="catalog-status" class:is-error={!!error} role="status">{searchMessage}</p>
   {#if !keyword}
    <div class="catalog-empty">
     <span class="search-symbol" aria-hidden="true"></span>
     <h2>{character?'从搜索一个角色开始':'从搜索一部作品开始'}</h2>
     <p>可使用中文译名、原名或常用别名。</p>
    </div>
   {:else if loading&&!items.length}
    <ul class="work-list result-list" aria-label="正在加载搜索结果" aria-busy="true">
     {#each Array.from({length:6}) as _}
      <li class="work-card skeleton-card" aria-hidden="true"><span class="work-cover"></span><span><i class="skeleton-line"></i><i class="skeleton-line"></i></span><span class="skeleton-action"></span></li>
     {/each}
    </ul>
   {:else if items.length}
    <ul class="work-list result-list" class:is-loading={loading} aria-label="搜索结果" aria-busy={loading}>
     {#each items as item,index (itemKey(item))}
      <li class="work-card has-work-details" class:selected={isMine(item)} class:collected={isCollected(item)} style={`--i:${Math.min(index,8)}`}>
       <div class="work-cover"><EntryImage entry={item} variant="catalog-thumb" preview={false}/></div>
       <div class="work-copy">
        <h3 class="work-title"><button type="button" class="work-details-trigger" title={item.title} aria-label={'查看详情 · '+item.title} onclick={()=>showDetail(item)}>{item.title}</button></h3>
        {#if item.original&&item.original!==item.title}<p class="work-original">{item.original}</p>{/if}
        <span class="work-source">{sourceLabel(item)}</span>
        {#if stateLabel(item)}<span class="work-card-state">{stateLabel(item)}</span>{/if}
       </div>
       {#if writable}
        <button type="button" class="button work-action" disabled={!canNominate||isUnavailable(item)||busy||localBusy===itemKey(item)} aria-label={actionLabel(item)+' · '+item.title} onclick={()=>nominate(item)}>{localBusy===itemKey(item)?'正在加入…':actionLabel(item)}</button>
       {/if}
      </li>
     {/each}
    </ul>
    {#if hasMore}
     <div class="catalog-more"><button type="button" class="button outline" disabled={loading} onclick={()=>search(true)}>{loading?'正在加载…':'加载更多'}</button></div>
    {/if}
   {/if}
  </div>
  <aside class="selection-panel">{@render selectionBody()}</aside>
 </div>
 <div class="selection-dock">
  <div><strong>提名名单</strong><span class="draft-sync" data-state={syncState}>{syncText}</span></div>
  <button type="button" class="button outline" onclick={openSheet}>查看名单 <span>{selectedCount} / {limit}</span></button>
 </div>
 <dialog class="selection-sheet" bind:this={sheetDialog} aria-label="我的提名名单">
  {@render selectionBody()}
  <div class="selection-sheet-close"><button type="button" class="button outline" onclick={closeSheet}>返回选择</button></div>
 </dialog>
</section>

<WorkDetailsDialog item={detailItem} bind:open={detailOpen}/>

<dialog class="poster-preview" bind:this={posterDialog} onclose={finishPosterClose} aria-labelledby="poster-preview-title">
 <header class="poster-preview-header">
  <h2 id="poster-preview-title">提名海报预览</h2>
  <button type="button" class="poster-preview-close" aria-label="关闭海报预览" onclick={closePoster}>×</button>
 </header>
 <div class="poster-preview-body">
  {#if posterState==='loading'}
   <p class="poster-preview-status" role="status">正在生成海报预览…</p>
  {:else if posterState==='error'}
   <p class="poster-preview-status is-error" role="alert">{posterError}</p>
  {:else if posterState==='ready'&&posterURL}
   <div class="poster-preview-image"><img src={posterURL} alt={`我的${posterTemplate.exportTitle}提名名单海报预览`}/></div>
  {/if}
 </div>
 <footer class="poster-preview-actions">
  <button type="button" class="button outline" onclick={closePoster}>取消</button>
  {#if posterState==='ready'&&posterURL}
   <a class="button" href={posterURL} download={posterTarget}>确认导出 PNG <span aria-hidden="true">↓</span></a>
  {/if}
 </footer>
</dialog>
