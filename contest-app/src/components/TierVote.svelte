<script>
 import {onDestroy,tick} from 'svelte';
 import {fly} from 'svelte/transition';

 import EntryImage from './EntryImage.svelte';
 let {unit,entries,busy,submit,user,countback=false}=$props();
 let lastPick=-Infinity;
 function storageKey(){return 'tier:v1:'+user+':'+unit.id}
 function restore(){
  const version=unit.ballot?.version||0;
  try{
   const d=JSON.parse(sessionStorage.getItem(storageKey()));
   if(d?.version===version&&Array.isArray(d.answers)&&d.answers.length===4&&d.answers.every(v=>typeof v==='string'&&/^[12]{0,33}$/.test(v)))return d.answers;
  }catch{}
  // A submitted ballot stores only tiers. Reconstruct a stable order within each tier.
  return Array.from({length:4},(_,i)=>{
   if(!version)return '';
   const ids=unit.entries.slice(12*i,12*i+12),v=unit.ballot.values;
   let h='',pair;
   while((pair=replay(ids,h).pair).length)h+=v[pair[0]]>v[pair[1]]?'1':'2';
   return h;
  });
 }
 $effect(()=>{
  const data=JSON.stringify({version:unit.ballot?.version||0,answers,group});
  try{sessionStorage.setItem(storageKey(),data)}catch{}
 });
 let group=$state(0);
 let answers=$state(restore());
 try{const g=JSON.parse(sessionStorage.getItem(storageKey()))?.group;if(Number.isInteger(g)&&g>=0&&g<4)group=g}catch{}
 let lastPlaced=$state(''),landingTimer;
 const reduced=typeof window!=='undefined'&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
 const moveDuration=reduced?0:220;
 function replay(ids,history){
  const order=[ids[0]];
  let cursor=0;
  for(const candidate of ids.slice(1)){
   let lo=0,hi=order.length;
   while(lo<hi){
    const mid=Math.floor((lo+hi)/2);
    if(cursor===history.length)return {order,pair:[candidate,order[mid]]};
    if(history[cursor++]==='1')hi=mid;else lo=mid+1;
   }
   order.splice(lo,0,candidate);
  }
  return {order,pair:[]};
 }
 let groups=$derived(answers.map((history,i)=>replay(unit.entries.slice(i*12,i*12+12),history)));
 let current=$derived(groups[group]);
 // Keep decoded covers for this group. Look ahead down both possible choices.
 const warmed=new Map();
 let pending=[],activeLoads=0,disposed=false,board;
 function pump(){
  while(!disposed && pending.length && activeLoads<3){
   const url=pending.shift();
   if(warmed.has(url))continue;
   const img=new Image();
   img.fetchPriority='low';warmed.set(url,img);activeLoads++;
   img.src=url;
   img.decode().catch(()=>warmed.delete(url)).finally(()=>{activeLoads--;pump()});
  }
 }
 $effect(()=>{
  const ids=unit.entries.slice(group*12,group*12+12);
  const h=answers[group];
  const soon=['1','2','11','12','21','22'].flatMap(t=>replay(ids,h+t).pair);
  const next=unit.entries.slice((group+1)*12,(group+1)*12+2);
  const choiceImage=id=>entries[id]?.image||entries[id]?.image_large||entries[id]?.image_small||'';
  const thumbImage=id=>entries[id]?.image_small||entries[id]?.image||entries[id]?.image_large||'';
  pending=[...new Set([
   ...soon.filter(id=>!current.pair.includes(id)).map(choiceImage),
   ...ids.map(thumbImage),
   ...next.map(thumbImage),
  ].filter(Boolean))];
  pump();
 });
 function animateBoard(){
  if(reduced||!board)return;
  const before=new Map([...board.querySelectorAll('[data-work]')].map(el=>[el.dataset.work,el.getBoundingClientRect()]));
  tick().then(()=>{
   if(!board)return;
   for(const el of board.querySelectorAll('[data-work]')){
    const prev=before.get(el.dataset.work);
    if(!prev)continue;
    const rect=el.getBoundingClientRect(),x=prev.left-rect.left,y=prev.top-rect.top;
    if(x||y)el.animate([{transform:`translate(${x}px,${y}px)`},{transform:'none'}],{duration:moveDuration,easing:'cubic-bezier(.22,1,.36,1)'});
   }
  });
 }
 function choose(index){
  const id=current.pair[index];
  if(!id||busy||performance.now()-lastPick<180)return;
  lastPick=performance.now();animateBoard();
  const candidate=current.pair[0],before=current.order.length;
  answers[group]+=String(index+1);
  lastPlaced=current.order.length>before?candidate:id;
  clearTimeout(landingTimer);
  landingTimer=setTimeout(()=>{lastPlaced=''},480);
 }
 function selectGroup(index){
  if(group===index)return;
  group=index;lastPlaced='';
 }
 function undo(){
  if(!answers[group])return;
  animateBoard();answers[group]=answers[group].slice(0,-1);
  lastPlaced='';
 }
 function shortcut(e){
  if(e.repeat||e.ctrlKey||e.metaKey||e.altKey||busy||e.target.closest?.('input,select,textarea,dialog,[contenteditable]')||document.querySelector('dialog[open]'))return;
  if(e.key==='Backspace'){e.preventDefault();undo();return}
  if(!current.pair.length)return;
  if(['1','2','ArrowLeft','ArrowRight'].includes(e.key)){
   e.preventDefault();choose(['1','ArrowLeft'].includes(e.key)?0:1);
  }
 }
 function bucket(i){
  if(!answers[group])return [];
  const n=current.order.length;
  return current.order.filter((_,j)=>Math.floor((j+.5)*4/n)===i);
 }
 function send(){
  const values={};
  for(const g of groups)g.order.forEach((id,i)=>values[id]=4-Math.floor(i/3));
  submit(values);
 }
 onDestroy(()=>{disposed=true;pending=[];warmed.clear();clearTimeout(landingTimer)});
</script>
<svelte:window onkeydown={shortcut}/>
<div class="tier-vote">
<details class="tier-help"><summary>排序规则与进度保存</summary><p class="guide">每档 3 部，S / A / B / C 分别计 4 / 3 / 2 / 1 分。{countback?'同分依次比较 S、A 票数，仍同分再加赛。':'同分加赛。'}{unit.ballot?'已提交，可在管理员截止前修改。':'本标签页保留进度，四组完成后统一提交。'}</p></details>
<nav class="tier-groups" aria-label="分档分组">{#each groups as g,i}<button type="button" class:active={group===i} aria-pressed={group===i} onclick={()=>selectGroup(i)}><span>{'ABCD'[i]} 组</span><small>{answers[i] ? g.order.length : 0}/12</small></button>{/each}</nav>
{#if current.pair.length}
 <div class="compare-head"><h3>你更喜欢哪一部？</h3><small>已选择 {answers[group].length} 次</small></div>
 <div class="pair">
  {#each current.pair as id,i (id)}
   <button type="button" disabled={busy} onclick={()=>choose(i)} in:fly={{x:reduced?0:i?9:-9,duration:reduced?0:155,opacity:reduced?1:.45}}>
    <EntryImage entry={entries[id]} variant="ballot-image" preview={false}/>
    <span>{entries[id].title}</span>
   </button>
  {/each}
 </div>
{:else}
 <div class="compare-head"><h3>本组比较完成</h3><small>已选择 {answers[group].length} 次</small></div>
{/if}
<div class="compare-actions"><button type="button" disabled={busy||!answers[group]} onclick={undo}>撤销上一步</button>
{#if !current.pair.length && groups.some(g=>g.pair.length)}<button type="button" onclick={()=>selectGroup(groups.findIndex(g=>g.pair.length))}>下一未完成组 →</button>{:else if current.pair.length}<small>按 1 / 2 选择</small>{/if}</div>
<div class="tier-heading"><h3>{current.pair.length?'当前暂定分档':'本组分档'}</h3><small>每次选择后即时更新</small></div>
<div class="tier-board" bind:this={board}>
 {#each ['S','A','B','C'] as tier,i}
  {@const items=bucket(i)}
  <div class="tier" data-tier={tier}>
   <b>{tier}</b>
   <div class="tier-items">
    {#each items as id (id)}
     <div class="tier-item" class:comparing={current.pair.includes(id)} class:just-placed={id===lastPlaced} in:fly={{y:reduced?0:6,duration:reduced?0:190,opacity:reduced?1:0}} data-work={id} title={entries[id].title}>
      <EntryImage entry={entries[id]} variant="tier-thumb" preview={false}/>
      <span class="tier-title">{entries[id].title}</span>
     </div>
    {/each}
    {#each Array(Math.max(0, 3-items.length)) as _,slot (slot)}
     <div class="tier-slot" aria-hidden="true"></div>
    {/each}
   </div>
  </div>
 {/each}
</div>
<button type="button" class="submit" disabled={busy||groups.some(g=>g.pair.length)} onclick={send}>{unit.ballot?'重新提交四组':'提交四组分档'}</button>
</div>
<style>
 .tier-vote{display:grid;gap:14px;--tier-line:#e2e2df;--tier-surface:#fff;--tier-soft:var(--festival-soft,#f0f0ef);--tier-muted:#747471}
 button{font:inherit;color:#30302e;cursor:pointer;transition:background-color 180ms cubic-bezier(.22,1,.36,1),border-color 180ms cubic-bezier(.22,1,.36,1),color 180ms cubic-bezier(.22,1,.36,1),transform 160ms cubic-bezier(.22,1,.36,1),box-shadow 180ms cubic-bezier(.22,1,.36,1)}
 button:disabled{opacity:.48;cursor:default}
 button:focus-visible{outline:none;box-shadow:inset 0 -2px var(--festival,#262626)}
 .tier-groups{display:flex;gap:8px;flex-wrap:wrap;margin:0}
 .tier-groups button{display:inline-flex;align-items:center;gap:8px;padding:8px 12px;border:1px solid var(--tier-line);border-radius:999px;background:var(--tier-surface);color:#656562}
 .tier-groups button:hover:not(:disabled){border-color:color-mix(in srgb,var(--festival,#262626) 42%,#dedede);background:var(--tier-soft);color:var(--festival-ink,#262626)}
 .tier-groups button.active{background:var(--festival-ink,#262626);border-color:var(--festival-ink,#262626);color:var(--festival-on,#fff);box-shadow:0 5px 14px #0000001c}
 .tier-groups small{font-size:11px;color:inherit;opacity:.76}
 .compare-head,.tier-heading{display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin:0}
 .compare-head h3,.tier-heading h3{margin:0;color:#30302e}
 .compare-head small,.tier-heading small{font-size:11px;color:var(--tier-muted)}
 .pair{position:relative;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
 .pair:after{content:'VS';position:absolute;top:45%;left:50%;transform:translate(-50%,-50%);border-radius:50%;background:var(--festival-ink,#262626);color:var(--festival-on,#fff);font:700 11px/32px system-ui;width:32px;text-align:center;pointer-events:none;border:3px solid #fff;box-shadow:0 4px 12px #00000018}
 .pair button{display:flex;flex-direction:column;align-items:center;gap:9px;min-width:0;padding:10px;border:1px solid var(--tier-line);border-radius:14px;background:var(--tier-surface);text-align:center;overflow:hidden;box-shadow:0 7px 20px #0000000a}
 .pair button:hover:not(:disabled){border-color:color-mix(in srgb,var(--festival,#262626) 46%,#dedede);transform:translateY(-2px);box-shadow:0 12px 26px #00000016}
 .pair button:active:not(:disabled){transform:translateY(0) scale(.99)}
 .pair button :global(.entry-media.ballot-image){width:100%;height:clamp(168px,26vh,280px);border-radius:9px;background:#f5f5f3}
 .pair button :global(img){object-fit:contain;transition:none}
 .pair button>span{min-width:0;overflow-wrap:anywhere;font-weight:650;line-height:1.5;color:#2f2f2d}
 .compare-actions{display:flex;align-items:center;gap:12px}
 .compare-actions button{padding:7px 12px;border:1px solid var(--tier-line);border-radius:999px;background:var(--tier-surface);font-size:12px;color:#656562}
 .compare-actions button:hover:not(:disabled){background:var(--tier-soft);border-color:color-mix(in srgb,var(--festival,#262626) 42%,#dedede);color:var(--festival-ink,#262626)}
 .tier-help,.guide{margin:0;padding:0;border:0;font-size:12px;color:#777774}
 .tier-help summary{font-size:12px;font-weight:500}
 .tier-board{display:grid;gap:8px;overflow:visible}
 .tier{display:grid;grid-template-columns:44px minmax(0,1fr);border:1px solid var(--tier-line);border-radius:10px;background:var(--tier-surface);overflow:visible;box-shadow:0 3px 10px #0000000a}
 .tier b{display:grid;place-items:center;border-radius:9px 0 0 9px;background:var(--festival-soft,#f0f0ef);color:var(--festival-ink,#262626);font-size:15px;font-weight:750;letter-spacing:.02em}
 .tier:nth-child(2) b{background:#ededea;color:#4c4c49}
 .tier:nth-child(3) b{background:#e8e8e5;color:#5a5a57}
 .tier:nth-child(4) b{background:#e2e2df;color:#666663}
 .tier-items{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));align-items:stretch;gap:7px;min-height:66px;padding:7px}
 .tier-item{display:grid;grid-template-columns:38px minmax(0,1fr);align-items:center;gap:8px;min-width:0;min-height:56px;padding:4px 8px 4px 4px;border:1px solid #e3e3df;border-radius:8px;background:#fbfbfa;color:#373735;transition:background-color 180ms ease,border-color 180ms ease,box-shadow 180ms ease,transform 180ms ease}
 .tier-item :global(.entry-media.tier-thumb){width:38px;height:50px;border:1px solid #e0e0dc;border-radius:5px;background:#efefec}
 .tier-item :global(.entry-media.tier-thumb img){object-fit:contain}
 .tier-item :global(.entry-media.tier-thumb .media-placeholder){gap:0;padding:3px}
 .tier-item :global(.entry-media.tier-thumb .media-placeholder small){display:none}
 .tier-title{display:-webkit-box;overflow:hidden;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow-wrap:anywhere;font-size:12px;font-weight:600;line-height:1.45}
 .tier-item.comparing{border-color:var(--festival,#262626);background:var(--festival-soft,#f0f0ef);box-shadow:inset 0 -2px var(--festival,#262626)}
 .tier-item.just-placed{border-color:color-mix(in srgb,var(--festival,#262626) 42%,#dedede);background:var(--festival-soft,#f0f0ef);color:var(--festival-ink,#262626);box-shadow:inset 0 -2px var(--festival,#262626);animation:motion-tier-land 460ms cubic-bezier(.22,1,.36,1)}
 .tier-slot{display:grid;place-items:center;min-height:56px;border:1px dashed #e2e2df;border-radius:8px;background:#fcfcfb;color:#b0b0ac}
 .tier-slot::after{content:"待定";font-size:10px;letter-spacing:.08em}
 .tier-vote > button.submit{justify-self:end;width:auto;min-width:184px;padding:11px 22px;border:1px solid var(--festival-ink,#262626);border-radius:999px;background:var(--festival-ink,#262626);color:var(--festival-on,#fff);font-weight:650}
 .tier-vote > button.submit:hover:not(:disabled){background:color-mix(in srgb,var(--festival-ink,#262626) 86%,#000);border-color:color-mix(in srgb,var(--festival-ink,#262626) 86%,#000);color:var(--festival-on,#fff)}
 @media(pointer:coarse),(max-width:600px){.compare-actions small{display:none}}
 @media(max-width:599px){
  .tier-vote{gap:8px}
  .tier-groups{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}
  .tier-groups button{justify-content:center;gap:4px;padding:8px 6px;min-height:40px}
  .tier-groups small{font-size:10px}
  .pair{gap:10px}
  .pair:after{width:26px;line-height:26px;font-size:9px}
  .pair button{padding:6px;gap:7px;border-radius:11px;min-height:0}
  .pair button :global(.entry-media.ballot-image){height:clamp(116px,19dvh,174px)}
  .pair button>span{font-size:13px;line-height:1.35;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
  .compare-actions{justify-content:flex-end}
  .compare-actions button{min-height:40px}
  .tier-heading{align-items:center}
  .tier{grid-template-columns:28px minmax(0,1fr);border-radius:9px}
  .tier b{border-radius:8px 0 0 8px;font-size:13px}
  .tier-board{gap:5px}
  .tier-items{grid-template-columns:repeat(3,minmax(0,1fr));gap:4px;min-height:0;padding:4px}
  .tier-item{display:flex;flex-direction:column;align-items:center;justify-content:flex-start;gap:4px;min-height:94px;padding:5px 4px 6px;border-radius:7px;text-align:center}
  .tier-item :global(.entry-media.tier-thumb){width:clamp(44px,14.5vw,60px);height:auto;aspect-ratio:3/4;border-radius:4px}
  .tier-title{min-height:28px;font-size:10.5px;line-height:1.35;text-align:center}
  .tier-slot{min-height:94px;border-radius:7px}
  .tier-slot::after{font-size:9px}
  .tier-vote > button.submit{justify-self:stretch;width:100%}
 }
</style>
