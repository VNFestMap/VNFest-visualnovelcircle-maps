<script>
 import {onMount,tick} from 'svelte';
 let {entry,variant='list',preview=true}=$props();
 let loaded=$state(false),failed=$state(false),open=$state(false),large=$state(''),largeFailed=$state(false),dialog,controller,returnFocus;
 let candidates=$derived([...new Set((['ballot-image','detail-cover'].includes(variant)?
   [entry?.image,entry?.image_large,entry?.image_small]:[entry?.image_small,entry?.image,entry?.image_large]).filter(Boolean))]);
 let index=$state(0);
 let image=$derived(candidates[index]||'');
 let sourceKey=$derived(candidates.join('|'));
 $effect(()=>{sourceKey;index=0;loaded=false;failed=false});
 function fallback(){
   if(index+1<candidates.length){index++;loaded=false}
   else failed=true;
 }
 async function show(){
   if(!image||failed||!preview)return;
   returnFocus=document.activeElement;large=entry.image_large||entry.image||image;largeFailed=false;open=true;await tick();dialog.showModal();
   if(!entry.image_large&&entry.sources?.length){
    controller?.abort();controller=new AbortController();const source=entry.sources[0],identity=source.provider+':'+source.id;
    try{const response=await fetch(`/api/contests/v1/catalog/entries/${encodeURIComponent(source.provider)}/${encodeURIComponent(source.id)}`,{signal:controller.signal,credentials:'same-origin'});const data=await response.json();if(open&&response.ok&&data.success&&entry.sources?.[0]?.provider+':'+entry.sources?.[0]?.id===identity)large=data.data.image_large||large}catch{/* Keep the saved image when the optional source refresh fails. */}
   }
 }
 function closed(event){if(event&&event.target!==dialog)return;controller?.abort();open=false;tick().then(()=>{if(returnFocus?.isConnected)returnFocus.focus()})}
 function close(){dialog?.close();closed()}
 onMount(()=>()=>controller?.abort());
</script>
<div class="entry-media {variant}" class:media-loaded={loaded&&!failed} class:media-failed={failed||!image}>
 {#if image&&!failed}
  {#if preview}<button type="button" class="media-open" aria-label={'查看'+(entry.title||'条目')+'图片'} onclick={show}><img src={image} alt={entry.title||'条目图片'} loading={variant==='ballot-image'&&!preview?'eager':'lazy'} fetchpriority={variant==='ballot-image'&&!preview?'high':'auto'} decoding="async" onload={()=>loaded=true} onerror={fallback}/><span class="media-caption" aria-hidden="true">查看图片</span></button>
  {:else}<img src={image} alt={entry.title||'条目图片'} loading={variant==='ballot-image'&&!preview?'eager':'lazy'} fetchpriority={variant==='ballot-image'&&!preview?'high':'auto'} decoding="async" onload={()=>loaded=true} onerror={fallback}/>{/if}
  {#if !loaded}<span class="media-loading" role="status">图片加载中</span>{/if}
 {:else}<span class="media-placeholder" role="img" aria-label={(entry.title||'条目')+(failed?'图片暂不可用':'暂无图片')}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="1.5"/><path d="m4 18 5-5 3 3 4-6 5 7"/></svg><small>{failed?'图片暂不可用':'暂无图片'}</small></span>{/if}
</div>
{#if open}<dialog class="image-preview" bind:this={dialog} onclose={closed} aria-label={(entry.title||'条目')+'图片预览'}><div class="dialog-head"><h2>{entry.title||'查看图片'}</h2><button class="icon" type="button" aria-label="关闭图片预览" onclick={close}>×</button></div>{#if !largeFailed}<img src={large} alt={entry.title||'条目图片'} onerror={()=>largeFailed=true}/>{:else}<p class="image-unavailable">图片暂不可用，请稍后重试。</p>{/if}</dialog>{/if}
