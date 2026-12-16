<script>
 import EntryImage from './EntryImage.svelte';
 let {event,entries}=$props();
 let bracket=$derived(event.rules.module==='bracket');
 let final=$derived(event.stages?.findLast(s=>['final','medals'].includes(s.kind)&&s.status==='settled')?.units?.[0]);
 let tier=$derived(event.rules.module==='tier');
 let ranked=$derived(event.rules.module!=='direct');
 let pools=$derived(event.stages?.find(stage=>stage.kind==='qualify')?.units || []);
 let scores=$derived(new Map((ranked ? final?.results || [] : pools.flatMap(pool=>pool.results || [])).map(row=>[row.entry,row])));
 let winners=$derived(event.results||[]);
 function score(id){
  const row=scores.get(id);
  if(event.rules.module==='bracket')return entries[id]?.work||'';
  if(!row)return '';
  if(tier)return row.total+' 分';
  if(final?.score_mode)return row.count?(row.total/row.count).toFixed(2)+' 分':'—';
  return row.total+' 票';
 }
</script>

<section class="awards" class:is-character={event.type==='moe'} aria-label="评选结果">
 <header>
  <h1>{ranked?'最终排名':'入选作品'}</h1>
  <span>{#if bracket}决赛与排位已结束 · {winners.length} 名角色入榜{:else}{#if final?.entries?.length}{final.entries.length} 部参评 · {/if}{winners.length} {event.type==='moe'?'名角色入榜':'部入选'}{/if}</span>
 </header>
 {#if ranked && final && event.stages.slice(event.stages.indexOf(final)+1).some(s=>s.kind==='runoff')}
  <p class="tie-note">分数为正式投票得分，最终名次已计入平票处理结果。</p>
 {/if}
 {#if ranked}
  <div class="podium">
   {#each winners.slice(0,3) as id,i (id)}
    <article>
     <EntryImage entry={entries[id]} variant="detail-cover"/>
     <b aria-label={'第 '+(i+1)+' 名'}>0{i+1}</b>
     <div class="caption"><strong>{entries[id]?.title}</strong><span style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%">{score(id)}</span></div>
    </article>
   {/each}
  </div>
 {/if}
 <div class="standings">
  {#each winners.slice(ranked?3:0) as id,i (id)}
   <div class="line">
    {#if ranked}<b>{String(i+4).padStart(2,'0')}</b>{:else}<b>{pools.find(pool=>pool.entries.includes(id))?.name}</b>{/if}
    <EntryImage entry={entries[id]} variant="result-thumb"/>
    <div class="name"><strong>{entries[id]?.title}</strong>
     {#if event.type==='moe' && entries[id]?.work}<small>{entries[id].work}</small>{:else if entries[id]?.original && entries[id].original!==entries[id].title}<small>{entries[id].original}</small>{/if}
    </div>
    {#if event.type!=='moe'}<span>{score(id)}</span>{/if}
   </div>
  {/each}
 </div>
</section>

<style>
 .awards{max-width:1100px;margin:auto;font-variant-numeric:tabular-nums}
 header{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:18px;flex-wrap:wrap}
 .awards h1{font-size:clamp(23px,3vw,32px)}
 header span{font-size:13px;color:#666}
 .tie-note{font-size:13px;color:#59595f;margin:-6px 0 16px}
 .awards article :global(.entry-media.media-failed){background:linear-gradient(125deg,#494952,#222228)}
 .awards article:first-child :global(.entry-media.media-failed){background:linear-gradient(125deg,var(--festival-ink),#242126 85%)}
 .awards article :global(.media-failed .media-placeholder){display:none}
 .podium{display:grid;grid-template-columns:1.35fr 1fr 1fr;gap:14px}
 article{position:relative;overflow:hidden;isolation:isolate;background:#26262a;color:white;border-radius:12px;height:clamp(230px,24vw,330px)}
 .awards article :global(.entry-media){position:absolute;inset:0;width:100%;height:100%;max-width:none;border:none;border-radius:0}
 article :global(.media-open),article :global(.media-open img){width:100%;height:100%;object-fit:cover;object-position:50% 32%}
 .awards.is-character article :global(.media-open img){object-fit:contain;object-position:50% 30%}
 article b{position:absolute;left:0;top:14px;background:#232326ef;font:italic 900 21px/34px system-ui;padding:0 21px 0 12px;clip-path:polygon(0 0,100% 0,78% 100%,0 100%);pointer-events:none}
 article:first-child b{background:var(--festival-ink)}
 .caption{position:absolute;inset:auto 0 0;padding:68px 18px 15px;background:linear-gradient(transparent,#0e0e12ed 85%);pointer-events:none}
 .caption strong{font-size:clamp(16px,1.7vw,23px);line-height:1.3;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;overflow-wrap:anywhere}
 .caption span{font-weight:600;font-size:14px}
 .standings{margin:18px 0;background:white;border-radius:12px;padding:0 20px;border:1px solid #0001}
 .line{display:flex;align-items:center;gap:16px;padding:10px 0}
 .line+.line{border-top:1px solid #eee}
 .line b{font:italic 800 17px system-ui;color:#707076;min-width:25px}
 .line :global(.entry-media.result-thumb){width:40px;height:52px;flex:none;border-radius:5px}
 .name{flex:1;min-width:0;overflow-wrap:anywhere}
 .name small{display:block;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
 .line span{font-weight:700;color:var(--festival-ink);white-space:nowrap}
 @media(max-width:680px){
  .podium{grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}
  article{height:155px}
  article:first-child{grid-column:1/-1;height:192px}
  article:first-child strong{font-size:21px}
  .caption{padding:46px 12px 9px}
  article b{font-size:17px;line-height:28px;top:10px}
  .standings{padding:0 12px;margin-top:12px}
  .line{gap:9px;padding:8px 0}
  .line b{font-size:15px;min-width:20px}
  .name small{font-size:11px}
 }
</style>
