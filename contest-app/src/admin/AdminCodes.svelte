<script>
  import { untrack } from 'svelte';
  import AdminModal from './AdminModal.svelte';
  import {
    formatDateTime, fromLocalInput, toLocalInput,
  } from './adminModel.js';

  let {
    eventData, api, busy = false, notify, onConflict, onChanged,
  } = $props();

  let codes = $state([]);
  let loading = $state(false);
  let loadError = $state('');
  let actionError = $state('');
  let count = $state(10);
  let expiry = $state(toLocalInput(Math.floor(Date.now() / 1000) + 7 * 86400));
  let generating = $state(false);
  let revokingId = $state('');
  let generated = $state([]);
  let generatedOpen = $state(false);
  let copied = $state(false);
  let loadSequence = 0;

  const enabled = $derived(eventData?.rules?.identity === 'code');

  $effect(() => {
    const id = eventData?.id;
    const version = eventData?.version;
    if (!id) return;
    untrack(() => loadCodes(version));
  });

  async function loadCodes() {
    const sequence = ++loadSequence;
    if (!enabled) {
      codes = [];
      loading = false;
      loadError = '';
      return;
    }
    loading = true;
    loadError = '';
    try {
      const rows = await api(`events/${encodeURIComponent(eventData.id)}/codes`);
      if (sequence === loadSequence) codes = rows || [];
    } catch (error) {
      if (sequence === loadSequence) {
        loadError = error?.message || '参与码列表加载失败';
      }
    } finally {
      if (sequence === loadSequence) loading = false;
    }
  }

  function handleError(error, fallback) {
    if (error?.code === 'version_conflict') {
      onConflict?.();
      return;
    }
    actionError = error?.message || fallback;
    notify?.(actionError);
  }

  async function generateCodes() {
    if (busy || generating) return;
    const deadline = fromLocalInput(expiry);
    if (!Number.isInteger(Number(count)) || Number(count) < 1 || Number(count) > 100) {
      actionError = '生成数量应为 1 至 100 个。';
      return;
    }
    if (!deadline || deadline <= Math.floor(Date.now() / 1000)) {
      actionError = '请选择晚于当前时间的有效期。';
      return;
    }
    generating = true;
    actionError = '';
    try {
      const result = await api(`events/${encodeURIComponent(eventData.id)}/codes`, {
        version: eventData.version,
        count: Number(count),
        deadline,
      });
      generated = result || [];
      copied = false;
      generatedOpen = true;
      notify?.(`已生成 ${generated.length} 个参与码`);
      await loadCodes();
      onChanged?.();
    } catch (error) {
      handleError(error, '参与码生成失败');
    } finally {
      generating = false;
    }
  }

  async function revokeCode(id) {
    if (busy || revokingId) return;
    revokingId = id;
    actionError = '';
    try {
      await api(`events/${encodeURIComponent(eventData.id)}/codes`, {
        version: eventData.version,
        code: id,
      });
      generated = generated.filter((item) => item.id !== id);
      notify?.('参与码已撤销');
      await loadCodes();
      onChanged?.();
    } catch (error) {
      handleError(error, '参与码撤销失败');
    } finally {
      revokingId = '';
    }
  }

  async function copyGenerated() {
    const text = generated.map((item) => item.code).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
      notify?.('参与码已复制');
    } catch {
      notify?.('浏览器未允许自动复制，请手动选择文本复制');
    }
  }

  function closeGenerated() {
    generatedOpen = false;
    generated = [];
    copied = false;
  }
</script>

<div class="ad-panel" data-panel="codes">
  <div class="ad-panel-head">
    <div>
      <span class="ad-eyebrow">参与方式</span>
      <h2>参与码</h2>
      <p>生成本次活动专用的参与码，并查看绑定与有效状态。</p>
    </div>
    {#if enabled}
      <button type="button" class="ad-btn" disabled={loading} onclick={loadCodes}>
        {loading ? '正在刷新…' : '刷新列表'}
      </button>
    {/if}
  </div>

  {#if !enabled}
    <div class="ad-notice ad-notice-info" role="note">
      <div>
        <strong>当前活动未采用参与码方式</strong>
        <p>活动使用平台账号登录参与。若后续活动规则启用参与码，可在这里生成、查看和撤销参与码。</p>
      </div>
    </div>
  {:else}
    <div class="ad-code-generator">
      <div class="ad-code-generator-copy">
        <span class="ad-code-mark" aria-hidden="true">#</span>
        <div>
          <h3>生成新的参与码</h3>
          <p>每个参与码可绑定一名参与者，到期或撤销后不能继续使用。</p>
        </div>
      </div>
      <div class="ad-code-form">
        <label class="ad-field">
          <span>生成数量</span>
          <div class="ad-input-suffix">
            <input
              type="number"
              min="1"
              max="100"
              step="1"
              value={count}
              oninput={(event) => (count = Number(event.currentTarget.value))}
            />
            <span>个</span>
          </div>
        </label>
        <label class="ad-field">
          <span>有效期至</span>
          <input
            type="datetime-local"
            value={expiry}
            oninput={(event) => (expiry = event.currentTarget.value)}
          />
        </label>
        <button
          type="button"
          class="ad-btn ad-btn-primary"
          disabled={busy || generating || loading}
          onclick={generateCodes}
        >{generating ? '正在生成…' : '生成参与码'}</button>
      </div>
    </div>

    {#if actionError}
      <div class="ad-notice ad-notice-warning" role="alert">
        <div><strong>操作未完成</strong><p>{actionError}</p></div>
        <button type="button" class="ad-btn ad-btn-small ad-btn-quiet" onclick={() => (actionError = '')}>关闭</button>
      </div>
    {/if}

    <div class="ad-section-head ad-code-list-head">
      <div>
        <h3>参与码记录</h3>
        <p>已生成的参与码不会再次显示完整内容，这里仅展示状态与有效期。</p>
      </div>
      <span class="ad-muted">共 {codes.length} 个</span>
    </div>

    {#if loading}
      <div class="ad-loading" role="status">正在读取参与码…</div>
    {:else if loadError}
      <div class="ad-notice ad-notice-warning" role="alert">
        <div><strong>参与码列表加载失败</strong><p>{loadError}</p></div>
        <button type="button" class="ad-btn ad-btn-small" onclick={loadCodes}>重试</button>
      </div>
    {:else if codes.length}
      <div class="ad-code-list">
        {#each codes as code, index (code.id)}
          <div class="ad-code-row" class:is-revoked={code.revoked}>
            <span class="ad-code-index">{String(index + 1).padStart(2, '0')}</span>
            <div class="ad-code-copy">
              <strong>参与码 {String(index + 1).padStart(2, '0')}</strong>
              <small>{formatDateTime(code.expires_at)} 到期</small>
            </div>
            <span class="ad-tag" class:is-bound={code.bound && !code.revoked}>
              {code.revoked ? '已撤销' : code.bound ? '已绑定' : '未使用'}
            </span>
            <button
              type="button"
              class="ad-btn ad-btn-small ad-btn-danger"
              disabled={code.revoked || busy || Boolean(revokingId)}
              onclick={() => revokeCode(code.id)}
            >{revokingId === code.id ? '撤销中…' : '撤销'}</button>
          </div>
        {/each}
      </div>
    {:else}
      <div class="ad-empty"><strong>还没有生成参与码</strong></div>
    {/if}
  {/if}
</div>

<AdminModal
  open={generatedOpen}
  title="新生成的参与码"
  width="min(620px, calc(100vw - 28px))"
  onClose={() => { if (!revokingId) closeGenerated(); }}
>
  <div class="ad-generated-codes">
    <div class="ad-notice ad-notice-warning">
      <div>
        <strong>完整参与码只显示这一次</strong>
        <p>关闭窗口后将无法再次查看完整内容，只能看到使用状态与有效期。</p>
      </div>
    </div>
    <div class="ad-generated-list">
      {#each generated as item, index (item.id)}
        <div class="ad-generated-row">
          <span>{String(index + 1).padStart(2, '0')}</span>
          <code>{item.code}</code>
          <button
            type="button"
            class="ad-btn ad-btn-small ad-btn-danger"
            disabled={Boolean(revokingId)}
            onclick={() => revokeCode(item.id)}
          >撤销</button>
        </div>
      {/each}
    </div>
  </div>
  {#snippet footer()}
    <span class="ad-modal-hint">建议复制后立即保存到安全位置</span>
    <button type="button" class="ad-btn" onclick={copyGenerated}>{copied ? '已复制' : '复制全部'}</button>
    <button type="button" class="ad-btn ad-btn-primary" disabled={Boolean(revokingId)} onclick={closeGenerated}>我已保存</button>
  {/snippet}
</AdminModal>
