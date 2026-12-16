<script>
  import { untrack } from 'svelte';
  import {
    formatDateTime, OPERATION_LABELS,
  } from './adminModel.js';

  let { eventData, api, revision = 0 } = $props();

  let operations = $state([]);
  let loading = $state(true);
  let error = $state('');
  let sequence = 0;

  $effect(() => {
    const id = eventData?.id;
    const version = eventData?.version;
    revision;
    if (!id) return;
    untrack(() => loadOperations());
  });

  async function loadOperations() {
    const current = ++sequence;
    loading = true;
    error = '';
    try {
      const rows = await api(`events/${encodeURIComponent(eventData.id)}/operations`);
      if (current === sequence) operations = rows || [];
    } catch (loadError) {
      if (current === sequence) {
        error = loadError?.message || '操作记录加载失败';
      }
    } finally {
      if (current === sequence) loading = false;
    }
  }
</script>

<div class="ad-panel" data-panel="audit">
  <div class="ad-panel-head">
    <div>
      <span class="ad-eyebrow">变更追踪</span>
      <h2>操作记录</h2>
      <p>活动创建、规则调整、名单整理、阶段推进和参与码操作都会保留记录。</p>
    </div>
    <button type="button" class="ad-btn" disabled={loading} onclick={loadOperations}>
      {loading ? '正在刷新…' : '刷新记录'}
    </button>
  </div>

  {#if loading}
    <div class="ad-loading" role="status">正在读取操作记录…</div>
  {:else if error}
    <div class="ad-notice ad-notice-warning" role="alert">
      <div><strong>操作记录加载失败</strong><p>{error}</p></div>
      <button type="button" class="ad-btn ad-btn-small" onclick={loadOperations}>重试</button>
    </div>
  {:else if operations.length}
    <div class="ad-audit-list">
      {#each operations as operation, index (operation.id || `${operation.at}-${index}`)}
        <article class="ad-audit-row">
          <span class="ad-audit-mark" aria-hidden="true"></span>
          <div class="ad-audit-main">
            <div>
              <strong>{OPERATION_LABELS[operation.action] || '活动调整'}</strong>
              <span class="ad-tag">第 {operation.version} 次更新</span>
            </div>
            <p>{operation.reason || '未填写附加说明'}</p>
          </div>
          <time datetime={new Date(operation.at * 1000).toISOString()}>
            {formatDateTime(operation.at, true)}
          </time>
        </article>
      {/each}
    </div>
  {:else}
    <div class="ad-empty"><strong>暂时没有操作记录</strong></div>
  {/if}
</div>
