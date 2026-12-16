<script>
  import { untrack } from 'svelte';
  import CatalogBrowser from '../components/CatalogBrowser.svelte';
  import EntryImage from '../components/EntryImage.svelte';
  import AdminModal from './AdminModal.svelte';
  import {
    activeEntries, getCurrentStage, normalizeEntryTitle, sourceLabel,
  } from './adminModel.js';

  let { eventData, api, busy = false, mutate } = $props();

  const PAGE_SIZE = 12;
  let query = $state('');
  let filter = $state('all');
  let page = $state(1);
  let selectedIds = $state([]);
  let catalogOpen = $state(false);
  let manualOpen = $state(false);
  let manualTitle = $state('');
  let editing = $state(null);
  let editTitle = $state('');
  let confirmAction = $state('');

  const currentStage = $derived(getCurrentStage(eventData));
  const editable = $derived(eventData.status === 'draft' || currentStage?.kind === 'nomination');
  const allEntries = $derived(eventData.entries || []);
  const active = $derived(activeEntries(eventData));
  const excluded = $derived(allEntries.filter((entry) => entry.status === 'excluded'));
  const duplicateGroups = $derived.by(() => {
    const byName = new Map();
    for (const entry of active) {
      for (const title of [entry.title, entry.original]) {
        const key = normalizeEntryTitle(title).normalize('NFKC').replace(/[\s・·]+/gu, '');
        if (!key) continue;
        if (!byName.has(key)) byName.set(key, new Set());
        byName.get(key).add(entry);
      }
    }
    const groups = new Map();
    for (const matches of byName.values()) {
      if (matches.size < 2) continue;
      const group = [...matches];
      groups.set(group.map(entry => entry.id).join(','), group);
    }
    return [...groups.values()];
  });
  const duplicateIds = $derived(new Set(duplicateGroups.flat().map(entry => entry.id)));
  const normalizedQuery = $derived(query.trim().toLocaleLowerCase());
  const filtered = $derived(allEntries.filter((entry) => {
    if (filter === 'active' && entry.status !== 'active') return false;
    if (filter === 'excluded' && entry.status !== 'excluded') return false;
    if (filter === 'duplicates' && !duplicateIds.has(entry.id)) return false;
    if (!normalizedQuery) return true;
    return `${entry.title || ''} ${entry.original || ''} ${entry.work || ''}`
      .toLocaleLowerCase().includes(normalizedQuery);
  }));
  const totalPages = $derived(Math.max(1, Math.ceil(filtered.length / PAGE_SIZE)));
  const safePage = $derived(Math.min(page, totalPages));
  const visible = $derived(filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE));
  const matchingIds = $derived(filtered.filter((entry) => entry.status === 'active').map((entry) => entry.id));
  const allMatchingSelected = $derived(
    matchingIds.length > 0 && matchingIds.every((id) => selectedIds.includes(id)),
  );
  const someMatchingSelected = $derived(
    matchingIds.some((id) => selectedIds.includes(id)) && !allMatchingSelected,
  );
  const selectedEntries = $derived(
    selectedIds.map((id) => allEntries.find((entry) => entry.id === id)).filter(Boolean),
  );
  const filters = $derived([
    ['all', '全部', allEntries.length],
    ['active', '已收录', active.length],
    ['duplicates', '可能重复', allEntries.filter((entry) => duplicateIds.has(entry.id)).length],
    ['excluded', '已排除', excluded.length],
  ]);

  $effect(() => {
    query;
    filter;
    selectedIds = [];
    page = 1;
  });
  $effect(() => {
    eventData.version;
    page = 1;
  });
  $effect(() => {
    eventData.version;
    untrack(() => {
      const activeIds = new Set(activeEntries(eventData).map((entry) => entry.id));
      const next = selectedIds.filter((id) => activeIds.has(id));
      if (next.length !== selectedIds.length) selectedIds = next;
    });
  });
  $effect(() => {
    if (page > totalPages) page = totalPages;
  });

  function toggleSelected(id) {
    selectedIds = selectedIds.includes(id)
      ? selectedIds.filter((item) => item !== id)
      : [...selectedIds, id];
  }

  function toggleMatching() {
    if (allMatchingSelected) {
      selectedIds = selectedIds.filter((id) => !matchingIds.includes(id));
      return;
    }
    selectedIds = [...selectedIds, ...matchingIds.filter((id) => !selectedIds.includes(id))];
  }

  async function addCatalog(item) {
    const result = await mutate('entries', { entry: item }, '条目已补充到候选名单');
    return Boolean(result);
  }

  async function addManual() {
    const title = manualTitle.trim();
    if (!title) return;
    const result = await mutate('entries', { entry: { title, sources: [] } }, '条目已补充到候选名单');
    if (result) {
      manualTitle = '';
      manualOpen = false;
    }
  }

  async function saveEdit() {
    const title = editTitle.trim();
    if (!title || !editing) return;
    const result = await mutate('entries', {
      entry: { id: editing.id, title, work: editing.work || '' },
    }, '条目名称已更新');
    if (result) {
      editing = null;
      editTitle = '';
    }
  }

  async function confirmSelectionAction() {
    if (!confirmAction || !selectedIds.length) return;
    const result = await mutate('entries', {
      ids: selectedIds,
      merge: confirmAction === 'merge',
    }, confirmAction === 'merge' ? '已合并选中条目' : '已排除选中条目');
    if (result) {
      selectedIds = [];
      confirmAction = '';
    }
  }

  function openEdit(entry) {
    editing = entry;
    editTitle = entry.title;
  }
</script>

<div class="ad-panel" data-panel="entries">
  <div class="ad-panel-head">
    <div>
      <span class="ad-eyebrow">候选名单</span>
      <h2>整理提名条目</h2>
      <p>合并来自不同知识库的重复条目、排除无效候选，或补充遗漏的条目。</p>
    </div>
    <div class="ad-summary-inline" aria-label="名单统计">
      <span><b>{active.length}</b> 项已收录</span>
      <span><b>{duplicateGroups.length}</b> 组可能重复</span>
      <span><b>{excluded.length}</b> 项已排除</span>
    </div>
  </div>

  {#if !editable}
    <div class="ad-notice ad-notice-info" role="note">
      <div>
        <strong>候选名单已冻结</strong>
        <p>提名阶段结算后，名单与来源关系会保留为当前阶段快照，不再接受修改。</p>
      </div>
    </div>
  {/if}

  {#if editable && duplicateGroups.length > 0}
    <div class="ad-notice ad-notice-warning" role="status">
      <div>
        <strong>系统识别到 {duplicateGroups.length} 组同名候选，建议核对来源</strong>
        <p>按名称和原名匹配。请核对来源、版本和关联作品后再合并。</p>
        <details><summary>逐组核对</summary>
          {#each duplicateGroups as group}
            <button type="button" class="ad-btn ad-btn-small" disabled={busy}
              onclick={() => { selectedIds = group.map(item => item.id); confirmAction = 'merge'; }}>
              核对 · {group.map(item => item.title).join(' / ')}
            </button>
          {/each}
        </details>
      </div>
    </div>
  {/if}

  <div class="ad-entry-toolbar">
    <input
      type="search"
      value={query}
      placeholder="搜索条目名称、原名或关联作品"
      aria-label="搜索候选名单"
      oninput={(event) => (query = event.currentTarget.value)}
    />
    {#if editable}
      <div class="ad-action-row">
        <button type="button" class="ad-btn ad-btn-primary" onclick={() => (catalogOpen = true)}>搜索并补充</button>
        {#if eventData.type!=='moe'}<button type="button" class="ad-btn" onclick={() => { manualTitle = ''; manualOpen = true; }}>手动补充</button>{/if}
      </div>
    {/if}
  </div>

  <div class="ad-list-toolbar">
    <div class="ad-filter-tabs" role="tablist" aria-label="候选名单筛选">
      {#each filters as [value, label, count]}
        <button
          type="button"
          role="tab"
          aria-selected={filter === value}
          class:is-active={filter === value}
          onclick={() => (filter = value)}
        >{label}<span>{count}</span></button>
      {/each}
    </div>
    {#if editable && selectedIds.length > 0}
      <div class="ad-selection-actions">
        <span>已选 {selectedIds.length} 项</span>
        <button
          type="button"
          class="ad-btn ad-btn-small"
          disabled={selectedIds.length < 2 || busy}
          onclick={() => (confirmAction = 'merge')}
        >合并选中</button>
        <button
          type="button"
          class="ad-btn ad-btn-small ad-btn-danger"
          disabled={busy}
          onclick={() => (confirmAction = 'exclude')}
        >排除选中</button>
        <button type="button" class="ad-btn ad-btn-small ad-btn-quiet" onclick={() => (selectedIds = [])}>清除</button>
      </div>
    {/if}
  </div>

  {#if visible.length > 0}
    <div class="ad-entry-table" role="table" aria-label="候选条目列表">
      <div class="ad-entry-row is-head" role="row">
        <span class="ad-entry-check">
          {#if editable}
            <input
              type="checkbox"
              aria-label="全选筛选范围内所有分页的已收录条目"
              indeterminate={someMatchingSelected}
              checked={allMatchingSelected}
              disabled={!matchingIds.length}
              onchange={toggleMatching}
            />
          {/if}
        </span>
        <span>{editable ? `全选 · ${matchingIds.length} 项` : '条目'}</span>
        <span>来源与状态</span>
        <span>操作</span>
      </div>
      {#each visible as entry (entry.id)}
        {@const duplicate = duplicateIds.has(entry.id)}
        {@const isExcluded = entry.status === 'excluded'}
        <div class="ad-entry-row" class:is-excluded={isExcluded} role="row">
          <span class="ad-entry-check">
            {#if editable}
              <input
                type="checkbox"
                checked={selectedIds.includes(entry.id)}
                disabled={isExcluded}
                aria-label={`选择《${entry.title}》`}
                onchange={() => toggleSelected(entry.id)}
              />
            {/if}
          </span>
          <div class="ad-entry-work">
            <EntryImage {entry} variant="list-thumb" />
            <div class="ad-entry-copy">
              <strong title={entry.title}>{entry.title}</strong>
              {#if entry.original && entry.original !== entry.title}<small>{entry.original}</small>{/if}
              {#if entry.work}<small>关联作品：{entry.work}</small>{/if}
            </div>
          </div>
          <div class="ad-entry-source">
            <div class="ad-tags">
              {#if (entry.sources || []).length > 0}
                {#each entry.sources as source (`${source.provider}:${source.id}`)}
                  <span class="ad-tag">{sourceLabel(source.provider)}</span>
                {/each}
              {:else}
                <span class="ad-tag">管理员补充</span>
              {/if}
              {#if isExcluded}<span class="ad-tag">已排除</span>{/if}
              {#if duplicate}<span class="ad-tag is-warning">可能重复</span>{/if}
              <span class="ad-tag is-nomination">{Number(entry.nomination_count) || 0} 人提名</span>
            </div>
            <small>
              {entry.sources?.length > 1
                ? `已合并 ${entry.sources.length} 个来源`
                : isExcluded ? '不进入后续阶段' : '进入后续阶段'}
            </small>
          </div>
          <div class="ad-entry-actions">
            {#if editable}
              <button type="button" class="ad-btn ad-btn-small ad-btn-quiet" onclick={() => openEdit(entry)}>编辑标题</button>
              {#if !isExcluded}
                <button type="button" class="ad-btn ad-btn-small ad-btn-quiet" disabled={busy}
                  onclick={() => { selectedIds=[entry.id]; confirmAction='exclude'; }}>排除</button>
              {/if}
            {/if}
          </div>
        </div>
      {/each}
    </div>
    <div class="ad-pagination">
      <span>第 {safePage} / {totalPages} 页 · 共 {filtered.length} 项</span>
      {#if filtered.length > PAGE_SIZE}
        <div>
          <button type="button" class="ad-btn ad-btn-small" disabled={safePage <= 1} onclick={() => (page = safePage - 1)}>上一页</button>
          <button type="button" class="ad-btn ad-btn-small" disabled={safePage >= totalPages} onclick={() => (page = safePage + 1)}>下一页</button>
        </div>
      {/if}
    </div>
  {:else}
    <div class="ad-empty">
      <strong>{allEntries.length ? '没有符合条件的条目' : '名单中还没有条目'}</strong>
      {#if editable && !allEntries.length}
        <button type="button" class="ad-btn ad-btn-primary" onclick={() => (catalogOpen = true)}>从 Bangumi 或 VNDB 补充</button>
      {/if}
    </div>
  {/if}
</div>

<AdminModal
  open={catalogOpen}
  title="搜索并补充条目"
  width="min(1080px, calc(100vw - 24px))"
  onClose={() => (catalogOpen = false)}
>
  <CatalogBrowser
    type={eventData.type==='moe'?'character':'work'}
    entries={allEntries}
    canNominate={editable}
    writable={editable}
    {busy}
    manager={true}
    onnominate={addCatalog}
  />
</AdminModal>

<AdminModal
  open={manualOpen}
  title="手动补充条目"
  width="min(480px, calc(100vw - 28px))"
  onClose={() => (manualOpen = false)}
>
  <div class="ad-modal-form">
    <label class="ad-field">
      <span>条目名称</span>
      <input
        maxlength="160"
        value={manualTitle}
        placeholder="请输入条目名称"
        oninput={(event) => (manualTitle = event.currentTarget.value)}
        onkeydown={(event) => { if (event.key === 'Enter') addManual(); }}
      />
    </label>
    <p class="ad-field-note">手动条目没有外部来源和自动封面，后续可继续编辑标题。</p>
  </div>
  {#snippet footer()}
    <button type="button" class="ad-btn" disabled={busy} onclick={() => (manualOpen = false)}>取消</button>
    <button type="button" class="ad-btn ad-btn-primary" disabled={busy || !manualTitle.trim()} onclick={addManual}>
      {busy ? '正在补充…' : '补充到名单'}
    </button>
  {/snippet}
</AdminModal>

<AdminModal
  open={Boolean(editing)}
  title="编辑条目名称"
  width="min(480px, calc(100vw - 28px))"
  onClose={() => { editing = null; editTitle = ''; }}
>
  <div class="ad-modal-form">
    <label class="ad-field">
      <span>条目名称</span>
      <input
        maxlength="160"
        value={editTitle}
        oninput={(event) => (editTitle = event.currentTarget.value)}
        onkeydown={(event) => { if (event.key === 'Enter') saveEdit(); }}
      />
    </label>
    <p class="ad-field-note">这里只调整展示标题，不会修改已保存的知识库来源。</p>
  </div>
  {#snippet footer()}
    <button type="button" class="ad-btn" disabled={busy} onclick={() => { editing = null; editTitle = ''; }}>取消</button>
    <button type="button" class="ad-btn ad-btn-primary" disabled={busy || !editTitle.trim()} onclick={saveEdit}>
      {busy ? '正在保存…' : '保存调整'}
    </button>
  {/snippet}
</AdminModal>

<AdminModal
  open={Boolean(confirmAction)}
  title={confirmAction === 'merge' ? '合并选中条目' : '排除选中条目'}
  width="min(520px, calc(100vw - 28px))"
  onClose={() => (confirmAction = '')}
>
  <div class="ad-confirm-copy">
    {#if confirmAction === 'merge'}
      <p>选择保留的条目。其余来源将并入该条目，同一人只计一次。</p>
      {#each selectedEntries as item (item.id)}
        <label class="merge-choice">
          <input type="radio" name="primaryEntry" checked={selectedIds[0]===item.id}
            onchange={() => selectedIds=[item.id,...selectedIds.filter(id=>id!==item.id)]}/>
          <EntryImage entry={item} variant="list-thumb" preview={false}/>
          <span>{item.title}<small>{item.work || item.original || ''} · {item.sources?.map(src=>sourceLabel(src.provider)).join(' / ') || '手动补充'} · {item.nomination_count || 0} 人提名</small></span>
        </label>
      {/each}
    {:else}
      <p>以下 {selectedEntries.length} 项条目将不进入后续阶段：</p>
      <ul>
        {#each selectedEntries as entry}<li>{entry.title}</li>{/each}
      </ul>
      <p class="ad-field-note">排除后将移出提名池和个人有效名单，后台保留原始记录。</p>
    {/if}
  </div>
  {#snippet footer()}
    <button type="button" class="ad-btn" disabled={busy} onclick={() => (confirmAction = '')}>取消</button>
    <button
      type="button"
      class="ad-btn ad-btn-primary"
      class:ad-btn-danger={confirmAction === 'exclude'}
      disabled={busy || !selectedEntries.length}
      onclick={confirmSelectionAction}
    >{busy ? '正在处理…' : (confirmAction === 'merge' ? '确认合并' : '确认排除')}</button>
  {/snippet}
</AdminModal>
