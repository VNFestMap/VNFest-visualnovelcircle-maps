<script>
 import {onMount,tick} from 'svelte';
 import Button from './shirone/Button.svelte';
 import EntryImage from './EntryImage.svelte';
 import WorkDetailsDialog from './WorkDetailsDialog.svelte';
 import {sourceName,sourceStatus,readableError} from '../presentation.js';
 let {type='character',entries=[],mineIDs=[],atLimit=false,canNominate=false,writable=true,busy=false,manager=false,identity='anonymous',onnominate}=$props();
 let query=$state(''),keyword=$state(''),filter=$state('all'),states=$state({}),sequence=0,controllers=new Map();
 let detail=$state(null),detailOpen=$state(false),localBusy=$state(false),nominationError=$state('');
 const providers=['bangumi','vndb'];
 const failureLabels={rate_limited:'请求较多，请稍后重试。',timeout:'来源请求超时。',parse_error:'来源响应暂时无法读取。',upstream_error:'来源暂时不可用。'};
 const sourceKey=item=>item?.sources?.[0]?.provider+':'+item?.sources?.[0]?.id;
 const sameSource=(entry,item)=>item?.sources?.some(itemSource=>entry.sources?.some(source=>source.provider===itemSource.provider&&source.id===itemSource.id));
 const matchingEntry=item=>entries.find(e=>e.status==='active'&&sameSource(e,item))||entries.find(e=>sameSource(e,item));
 const isCollected=item=>Boolean(matchingEntry(item));
 const isExcluded=item=>{const entry=matchingEntry(item);return Boolean(entry)&&entry.status!=='active'};
 const isMine=item=>{const entry=entries.find(e=>e.status==='active'&&sameSource(e,item));return Boolean(entry)&&mineIDs.includes(entry.id)};
 const canJoinExisting=item=>!manager&&isCollected(item)&&!isMine(item)&&!isExcluded(item);
 const isUnavailable=item=>manager?isCollected(item):isMine(item)||isExcluded(item);
 const isPossibleDuplicate=item=>!isCollected(item)&&entries.some(e=>e.status==='active'&&e.title.trim().toLocaleLowerCase()===item.title.trim().toLocaleLowerCase());
 const collectedLabel=item=>isMine(item)?'已在我的提名中':isExcluded(item)?'当前不可提名':manager?'已收录':'已有人提名，可加入';
 const actionLabel=item=>isMine(item)?'已提名':isExcluded(item)?'不可提名':manager?(isCollected(item)?'已收录':'补充'):(canJoinExisting(item)?'加入提名':'提名');
 const identityHint=()=>atLimit?'提名名额已满，可在我的提名中移除作品。':identity==='account'?'登录后可提名。':identity==='code'?'请先验证参与码。':'';
 async function request(provider,page=1,append=false){
   const term=keyword,requestID=sequence;controllers.get(provider)?.abort();const controller=new AbortController();controllers.set(provider,controller);
   const previous=states[provider];states={...states,[provider]:{...previous,loading:true,error:'',requestedPage:page}};
   try{
    const response=await fetch('/api/contests/v1/catalog/search?'+new URLSearchParams({type,keyword:term,provider,page:String(page)}),{signal:controller.signal,credentials:'same-origin'});const result=await response.json();
    if(controller.signal.aborted||requestID!==sequence||term!==keyword)return;
    if(!response.ok||!result.success){const error=new Error(result.message||'搜索未完成');error.code=result.code;throw error}
    const data=result.data,status=data.sources[provider],items=append?[...(previous?.items||[]),...data.items]:data.items;
    const unique=[...new Map(items.map(item=>[sourceKey(item),item])).values()];
    states={...states,[provider]:{items:unique,status,loading:false,page:data.pagination?.[provider]?.page||page,hasMore:!!data.pagination?.[provider]?.has_more,error:failureLabels[status]||'',requestedPage:page}};
   }catch(error){if(error.name==='AbortError'||requestID!==sequence)return;states={...states,[provider]:{...previous,loading:false,error:readableError(error),status:'upstream_error',requestedPage:page}}}
 }
 function search(){
   if(!query.trim())return;
   const changed=keyword!==query.trim();keyword=query.trim();sequence++;for(const controller of controllers.values())controller.abort();
   if(changed)states={};
   for(const provider of providers)request(provider);
 }
 function showDetail(item){nominationError='';detail=item;detailOpen=true}
 function closeDetail(){detailOpen=false}
 async function nominate(item){
   if(!writable||!canNominate||busy||localBusy||isUnavailable(item))return;
   localBusy=true;nominationError='';try{const ok=await onnominate(item);if(ok&&detailOpen)closeDetail();if(ok===false)nominationError='提名未完成，请查看提示后重试。'}catch(error){nominationError=readableError(error)}finally{localBusy=false}
 }
 onMount(()=>()=>{for(const controller of controllers.values())controller.abort()});
</script>

<section class="catalog-browser" aria-label={type==='character'?'角色搜索':'作品搜索'}>
 <form class="searchbar" onsubmit={e=>{e.preventDefault();e.currentTarget.querySelector('input')?.blur();search()}}><input enterkeyhint="search" type="search" aria-label={manager?'管理搜索关键词':'搜索关键词'} placeholder={type==='character'?'搜索角色名称或别名':'搜索作品名称或别名'} bind:value={query}/><Button type="submit" label="搜索" disabled={!query.trim()}/></form>
 <div class="catalog-toolbar"><div class="source-filters" role="group" aria-label="搜索来源">{#each [{id:'all',label:'全部'},{id:'bangumi',label:'Bangumi'},{id:'vndb',label:'VNDB'}] as source}<button type="button" aria-pressed={filter===source.id} class:active={filter===source.id} onclick={()=>filter=source.id}>{source.label}</button>{/each}</div>{#if keyword}<span class="hint">搜索：{keyword}</span>{/if}</div>
 {#if !keyword}<p class="catalog-intro hint">{type==='character'?'输入角色名称，查看来源信息后提名。':'输入作品名称，查看来源信息后提名。'}</p>{/if}
 {#if atLimit}<p class="hint">{identityHint()}</p>{/if}
 {#if nominationError&&!detailOpen}<p class="catalog-error" role="alert">{nominationError}</p>{/if}
 {#each providers.filter(p=>filter==='all'||filter===p) as provider}
  {@const state=states[provider]}
  {#if keyword}<section class="catalog-source" aria-label={sourceName(provider)+'搜索结果'} aria-busy={!!state?.loading}>
   <div class="catalog-source-head"><h3>{sourceName(provider)}</h3><span class="hint" role="status">{state?.loading?'正在搜索':state?.error?'暂不可用':state?.status==='empty'?'无结果':state?.items?state.items.length+' 项':''}</span></div>
   {#if state?.error}<div class="catalog-source-error" role="status"><span>{state.error}</span><Button label="重试" variant="text" onclick={()=>request(provider,state.requestedPage||1,(state.requestedPage||1)>1)}/></div>{/if}
   {#if state?.items?.length}<div class="catalog-grid">
    {#each state.items as item,index (sourceKey(item))}<article class="catalog-card" class:collected={isCollected(item)} style={`--i:${Math.min(index,9)}`}>
     <button type="button" class="catalog-cover" aria-label={'查看详情 · '+item.title} onclick={()=>showDetail(item)}><EntryImage entry={item} variant="catalog-thumb" preview={false}/></button>
     <div class="catalog-card-copy"><button type="button" class="catalog-title" onclick={()=>showDetail(item)}>{item.title}</button>{#if item.original&&item.original!==item.title}<small>{item.original}</small>{/if}{#if item.work}<small>{item.work}</small>{/if}{#if item.developers?.length}<small>{item.developers.join(' / ')}</small>{/if}{#if item.released}<small>{item.released}</small>{/if}<span class="catalog-card-state">{#if isMine(item)||manager&&isCollected(item)||isExcluded(item)}{collectedLabel(item)}{:else if canJoinExisting(item)}已有提名，可加入你的名单{:else if isPossibleDuplicate(item)}可能重复，请核对来源{/if}</span>
     <div class="catalog-card-actions"><Button label="查看详情" variant="text" onclick={()=>showDetail(item)}/>{#if writable}<Button label={actionLabel(item)} variant="outlined" disabled={isUnavailable(item)||!canNominate||busy||localBusy} onclick={()=>nominate(item)}/>{/if}</div></div>
    </article>{/each}
   </div>{:else if state?.loading}<div class="catalog-skeleton" role="status">正在加载来源结果</div>{:else if state?.status==='empty'}<p class="catalog-empty hint">没有找到匹配条目，可以尝试原名或别名。</p>{/if}
   {#if state?.hasMore&&!state?.error}<div class="catalog-more"><Button label={state.loading?'正在加载':'加载更多'} variant="tonal" disabled={state.loading} onclick={()=>request(provider,(state.page||1)+1,true)}/></div>{/if}
  </section>{/if}
 {/each}
 {#if writable&&!canNominate}<p class="hint catalog-identity-hint">{identityHint()}</p>{/if}
</section>

<WorkDetailsDialog item={detail} bind:open={detailOpen}/>
