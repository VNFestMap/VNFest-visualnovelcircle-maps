<script>
 import {onMount,tick} from 'svelte';
 import Button from './shirone/Button.svelte';
 import EntryImage from './EntryImage.svelte';
 import {sourceName,sourceStatus,readableError} from '../presentation.js';
 let {type='character',entries=[],canNominate=false,writable=true,busy=false,manager=false,identity='anonymous',onnominate}=$props();
 let query=$state(''),keyword=$state(''),filter=$state('all'),states=$state({}),sequence=0,controllers=new Map();
 let detail=$state(null),detailLoading=$state(false),detailError=$state(''),detailOpen=$state(false),detailDialog,detailController,detailSequence=0,localBusy=$state(false),nominationError=$state('');
 const providers=['bangumi','vndb'];
 const failureLabels={rate_limited:'请求较多，请稍后重试。',timeout:'来源请求超时。',parse_error:'来源响应暂时无法读取。',upstream_error:'来源暂时不可用。'};
 const sourceKey=item=>item?.sources?.[0]?.provider+':'+item?.sources?.[0]?.id;
 const isCollected=item=>entries.some(e=>e.sources?.some(source=>source.provider===item.sources?.[0]?.provider&&source.id===item.sources?.[0]?.id));
 const isPossibleDuplicate=item=>!isCollected(item)&&entries.some(e=>e.status==='active'&&e.title.trim().toLocaleLowerCase()===item.title.trim().toLocaleLowerCase());
 const identityHint=()=>identity==='account'?'登录并确认参与后可提名。':identity==='code'?'输入参与码并确认参与后可提名。':'确认参与后可提名。';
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
 async function showDetail(item){
   detailController?.abort();detailController=new AbortController();const requestID=++detailSequence;detail=item;detailError='';nominationError='';detailLoading=true;detailOpen=true;await tick();if(!detailDialog.open)detailDialog.showModal();
   const source=item.sources[0];
   try{const response=await fetch(`/api/contests/v1/catalog/entries/${encodeURIComponent(source.provider)}/${encodeURIComponent(source.id)}`,{signal:detailController.signal,credentials:'same-origin'});const data=await response.json();if(requestID!==detailSequence||!detailOpen)return;if(!response.ok||!data.success)throw Error(data.message||'详情暂不可用');detail=data.data}catch(error){if(error.name!=='AbortError'&&requestID===detailSequence)detailError=readableError(error)}finally{if(requestID===detailSequence)detailLoading=false}
 }
 function closeDetail(){detailController?.abort();detailSequence++;detailDialog?.close();detailOpen=false}
 async function nominate(item){
   if(!writable||!canNominate||busy||localBusy||isCollected(item))return;
   localBusy=true;nominationError='';try{const ok=await onnominate(item);if(ok===false)nominationError='提名未完成，请查看提示后重试。'}catch(error){nominationError=readableError(error)}finally{localBusy=false}
 }
 onMount(()=>()=>{for(const controller of controllers.values())controller.abort();detailController?.abort()});
</script>

<section class="catalog-browser" aria-label={type==='character'?'角色搜索':'作品搜索'}>
 <form class="searchbar" onsubmit={e=>{e.preventDefault();search()}}><input aria-label={manager?'管理搜索关键词':'搜索关键词'} placeholder={type==='character'?'搜索角色名称或别名':'搜索作品名称或别名'} bind:value={query}/><Button type="submit" label="搜索" disabled={!query.trim()}/></form>
 <div class="catalog-toolbar"><div class="source-filters" role="group" aria-label="搜索来源">{#each [{id:'all',label:'全部'},{id:'bangumi',label:'Bangumi'},{id:'vndb',label:'VNDB'}] as source}<button type="button" aria-pressed={filter===source.id} class:active={filter===source.id} onclick={()=>filter=source.id}>{source.label}</button>{/each}</div>{#if keyword}<span class="hint">搜索：{keyword}</span>{/if}</div>
 {#if !keyword}<p class="catalog-intro hint">{type==='character'?'输入角色名称，查看来源信息后提名。':'输入作品名称，查看来源信息后提名。'}</p>{/if}
 {#if nominationError&&!detailOpen}<p class="catalog-error" role="alert">{nominationError}</p>{/if}
 {#each providers.filter(p=>filter==='all'||filter===p) as provider}
  {@const state=states[provider]}
  {#if keyword}<section class="catalog-source" aria-label={sourceName(provider)+'搜索结果'} aria-busy={!!state?.loading}>
   <div class="catalog-source-head"><h3>{sourceName(provider)}</h3><span class="hint" role="status">{state?.loading?'正在搜索':state?.error?'暂不可用':state?.status==='empty'?'无结果':state?.items?state.items.length+' 项':''}</span></div>
   {#if state?.error}<div class="catalog-source-error" role="status"><span>{state.error}</span><Button label="重试" variant="text" onclick={()=>request(provider,state.requestedPage||1,(state.requestedPage||1)>1)}/></div>{/if}
   {#if state?.items?.length}<div class="catalog-grid">
    {#each state.items as item (sourceKey(item))}<article class="catalog-card" class:collected={isCollected(item)}>
     <EntryImage entry={item} variant="catalog-thumb"/>
     <div class="catalog-card-copy"><strong>{item.title}</strong>{#if item.original&&item.original!==item.title}<small>{item.original}</small>{/if}{#if item.work}<small>{item.work}</small>{/if}{#if item.developers?.length}<small>{item.developers.join(' / ')}</small>{/if}{#if item.released}<small>{item.released}</small>{/if}<span class="catalog-card-state">{#if isCollected(item)}已收录{:else if isPossibleDuplicate(item)}可能重复，请核对来源{/if}</span>
     <div class="catalog-card-actions"><Button label="查看详情" variant="text" onclick={()=>showDetail(item)}/>{#if writable}<Button label={isCollected(item)?'已收录':manager?'补充':'提名'} variant="outlined" disabled={isCollected(item)||!canNominate||busy||localBusy} onclick={()=>nominate(item)}/>{/if}</div></div>
    </article>{/each}
   </div>{:else if state?.loading}<div class="catalog-skeleton" role="status">正在加载来源结果</div>{:else if state?.status==='empty'}<p class="catalog-empty hint">没有找到匹配条目，可以尝试原名或别名。</p>{/if}
   {#if state?.hasMore&&!state?.error}<div class="catalog-more"><Button label={state.loading?'正在加载':'加载更多'} variant="tonal" disabled={state.loading} onclick={()=>request(provider,(state.page||1)+1,true)}/></div>{/if}
  </section>{/if}
 {/each}
 {#if writable&&!canNominate}<p class="hint catalog-identity-hint">{identityHint()}</p>{/if}
</section>

{#if detailOpen&&detail}<dialog class="catalog-detail" bind:this={detailDialog} onclose={event=>{if(event.target!==detailDialog)return;detailController?.abort();detailOpen=false}} aria-labelledby="catalog-detail-title">
 <div class="dialog-head"><h2 id="catalog-detail-title">条目详情</h2><button class="icon" type="button" aria-label="关闭条目详情" onclick={closeDetail}>×</button></div>
 <div class="catalog-detail-layout"><EntryImage entry={detail} variant="detail-cover"/><div><span class="chip">{sourceName(detail.sources[0].provider)}</span><h3>{detail.title}</h3>{#if detail.original&&detail.original!==detail.title}<p class="detail-original">{detail.original}</p>{/if}
 {#if detailLoading}<p class="hint" role="status">正在读取详情</p>{/if}{#if detailError}<p class="catalog-error" role="status">{detailError}</p>{/if}
 {#if detail.aliases?.length}<div class="detail-field"><strong>别名</strong><p>{detail.aliases.join(' / ')}</p></div>{/if}
 {#if detail.works?.length}<div class="detail-field"><strong>关联作品</strong>{#each detail.works as work}<a href={work.url} target="_blank" rel="noreferrer">{work.title}</a>{/each}</div>{:else if detail.related_status==='unavailable'}<p class="hint">关联作品暂不可用。</p>{/if}
 {#if detail.developers?.length}<div class="detail-field"><strong>开发商</strong><p>{detail.developers.join(' / ')}</p></div>{/if}{#if detail.released}<div class="detail-field"><strong>发行日期</strong><p>{detail.released}</p></div>{/if}
 <a class="detail-source-link" href={detail.sources[0].url} target="_blank" rel="noreferrer">查看来源条目 ↗</a></div></div>
 {#if isPossibleDuplicate(detail)}<p class="hint">已有同名提名，请核对来源。不同来源的条目由管理员确认是否合并。</p>{/if}
 {#if nominationError}<p class="catalog-error" role="alert">{nominationError}</p>{/if}
 <div class="actionbar"><span>{isCollected(detail)?'已收录':!writable?'当前阶段不可提名':!canNominate?identityHint():''}</span>{#if writable}<Button label={isCollected(detail)?'已收录':manager?'补充条目':'确认提名'} disabled={!canNominate||isCollected(detail)||busy||localBusy||detailLoading||!!detailError} onclick={()=>nominate(detail)}/>{/if}</div>
</dialog>{/if}
