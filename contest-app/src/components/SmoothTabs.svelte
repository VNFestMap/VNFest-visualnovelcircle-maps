<script>
  import {onMount,tick} from 'svelte';
  let {items=[],value,onchange,label='页面',prefix='tab',panelId='',panelPrefix='',className=''}=$props();
  let root,indicator=$state({x:0,width:0}),frame,observer;
  function measure(){
    const selected=root?.querySelector('[aria-selected="true"]');
    if(selected)indicator={x:selected.offsetLeft,width:selected.offsetWidth};
  }
  function schedule(){cancelAnimationFrame(frame);frame=requestAnimationFrame(measure)}
  function reveal(behavior='auto'){
    if(!root?.closest('.contest-refined')||root.scrollWidth<=root.clientWidth+1)return;
    const selected=root.querySelector('[aria-selected="true"]');
    if(!selected)return;
    const left=selected.offsetLeft-(root.clientWidth-selected.offsetWidth)/2;
    const target=Math.max(0,Math.min(root.scrollWidth-root.clientWidth,left));
    if(Math.abs(root.scrollLeft-target)<2)return;
    if(behavior==='instant'||matchMedia('(prefers-reduced-motion: reduce)').matches)root.scrollLeft=target;
    else root.scrollTo({left:target,behavior});
  }
  $effect(()=>{value;items;tick().then(()=>{schedule();reveal('auto')})});
  onMount(()=>{observer=new ResizeObserver(()=>{schedule();reveal('auto')});observer.observe(root);schedule();requestAnimationFrame(()=>reveal('auto'));return()=>{observer.disconnect();cancelAnimationFrame(frame)}});
  async function choose(id){await onchange(id);await tick();if(!root?.isConnected)return;const selected=root.querySelector('[aria-selected="true"]'),behavior=matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth';if(selected){if(root.closest('.contest-refined'))root.scrollTo({left:selected.offsetLeft-(root.clientWidth-selected.offsetWidth)/2,behavior});else selected.scrollIntoView({block:'nearest',inline:'nearest',behavior})}schedule()}
  function keyboard(e,index){
    let next=index;
    if(e.key==='ArrowRight')next=(index+1)%items.length;
    else if(e.key==='ArrowLeft')next=(index-1+items.length)%items.length;
    else if(e.key==='Home')next=0;
    else if(e.key==='End')next=items.length-1;
    else return;
    e.preventDefault();choose(items[next].id);root.querySelectorAll('[role="tab"]')[next]?.focus();
  }
</script>
<div class="smooth-tabs {className}" role="tablist" aria-label={label} bind:this={root}>
  <span class="tab-indicator" aria-hidden="true" style:width={indicator.width+'px'} style:transform={'translateX('+indicator.x+'px)'}/>
  {#each items as item,i}
    <button type="button" role="tab" id={prefix+'-'+item.id} aria-controls={panelPrefix?panelPrefix+item.id:panelId||undefined} aria-selected={value===item.id} tabindex={value===item.id?0:-1} class:active={value===item.id} onclick={()=>choose(item.id)} onkeydown={e=>keyboard(e,i)}>{item.label}{#if item.current}<span class="current-dot" aria-label="当前阶段"></span>{/if}</button>
  {/each}
</div>
