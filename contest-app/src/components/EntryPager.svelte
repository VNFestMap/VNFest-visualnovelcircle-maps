<script>
 let {items=[],selected=[],visible=$bindable([]),manager=false,selectable=false,label='条目'}=$props();
 let showFilters=$state(false);
 let query=$state(''),provider=$state(''),status=$state(''),onlySelected=$state(false),page=$state(1);
 let selectedIDs=$derived(new Set(selected));
 let filtered=$derived(items.filter(x=>(!query||[x.title,x.original,x.work].filter(Boolean).join(' ').toLocaleLowerCase().replace(/\s+/g,'').includes(query.trim().toLocaleLowerCase().replace(/\s+/g,'')))&&(!provider||(provider==='manual'?!x.sources?.length:x.sources?.some(s=>s.provider.startsWith(provider))))&&(!status||x.status===status)&&(!onlySelected||selectedIDs.has(x.id))));
 let pages=$derived(Math.max(1,Math.ceil(filtered.length/48)));
 $effect(()=>{query;provider;status;onlySelected;page=1});
 $effect(()=>{if(page>pages)page=pages;visible=filtered.slice((page-1)*48,page*48)});
</script>
<div class="entry-pager" aria-label={label+'筛选与分页'}>
 <div class="entry-filter" class:filters-open={showFilters}><input type="search" aria-label={'搜索'+label} placeholder={'搜索'+label} bind:value={query}/>
 {#if selectable&&!manager}<button type="button" class="mobile-filter-toggle" aria-expanded={showFilters} onclick={()=>showFilters=!showFilters}>{showFilters?'收起':provider||onlySelected?'已筛选':'筛选'}</button>{/if}
 <select aria-label="条目来源" bind:value={provider}><option value="">全部来源</option><option value="bangumi">Bangumi</option><option value="vndb">VNDB</option><option value="manual">管理员补充</option></select>{#if manager}<select aria-label="收录状态" bind:value={status}><option value="">全部状态</option><option value="active">已收录</option><option value="excluded">已排除</option></select>{/if}{#if selectable}<label class="check"><input type="checkbox" bind:checked={onlySelected}/>仅看已选</label>{/if}</div>
 <div class="entry-pagination"><span>共 {filtered.length} 项{selectable?' · 已选 '+selectedIDs.size+' 项':''}</span><div><button type="button" disabled={page<=1} onclick={()=>page--} aria-label="上一页">上一页</button><span aria-live="polite">{page} / {pages}</span><button type="button" disabled={page>=pages} onclick={()=>page++} aria-label="下一页">下一页</button></div></div>
 {#if !filtered.length}<p class="hint">没有符合条件的条目。</p>{/if}
</div>
