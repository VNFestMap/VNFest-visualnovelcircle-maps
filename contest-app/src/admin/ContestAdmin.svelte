<script>
  let expanded = $state(false);
  import { onMount, tick } from 'svelte';
  import QRCode from 'qrcode';
  import SmoothTabs from '../components/SmoothTabs.svelte';
  import AdminMembers from './AdminMembers.svelte';
  import AdminAudit from './AdminAudit.svelte';
  import AdminCodes from './AdminCodes.svelte';
  import AdminEntries from './AdminEntries.svelte';
  import AdminModal from './AdminModal.svelte';
  import AdminOverview from './AdminOverview.svelte';
  import AdminStages from './AdminStages.svelte';
  import {
    activeEntries, buildLifecycle, contestModeLabel, contestRulesFromForm,
    contestStatus, contestTemplateFromForm, formatDateTime, getCurrentStage, getStageStatus,
  } from './adminModel.js';
  import '../styles/admin.css';

  let {
    event, auth, api, busy = false, onUpdated, onBack, notify,
  } = $props();

  const VALID_TABS = ['overview', 'entries', 'stages', 'members', 'codes', 'audit'];

  function initialTab() {
    const requested = new URLSearchParams(location.search).get('tab');
    return VALID_TABS.includes(requested) ? requested : 'overview';
  }

  function writeTabToURL(tab) {
    const url = new URL(location.href);
    if (tab === 'overview') url.searchParams.delete('tab');
    else url.searchParams.set('tab', tab);
    history.replaceState({ ...(history.state || {}), contestAdminTab: tab }, '', url);
  }

  let activeTab = $state(initialTab());
  let visited = $state([initialTab()]);
  let working = $state(false);
  let error = $state('');
  let conflict = $state(false);
  let revision = $state(0);
  let dirty = $state(false);
  let publishOpen = $state(false);
  let shareOpen = $state(false);
  let leaveOpen = $state(false);
  let qr = $state('');
  let shareCopied = $state(false);

  const status = $derived(contestStatus(event));
  const currentStage = $derived(getCurrentStage(event));
  const stageState = $derived(getStageStatus(event, currentStage, Date.now() / 1000));
  const lifecycle = $derived(buildLifecycle(event));
  const activeCount = $derived(activeEntries(event).length);
  const candidateUnit = $derived(event?.type === 'moe' ? '名' : '项');
  const modeLabel = $derived(contestModeLabel(event));
  const hasCodes = $derived(event.rules?.identity === 'code');
  const shareURL = $derived(event
    ? `${location.origin}/contests/${encodeURIComponent(event.slug || event.id)}/`
    : '');
  const tabs = $derived([
    { id: 'overview', label: '概览与配置' },
    { id: 'entries', label: `名单整理 · ${activeCount}` },
    { id: 'stages', label: '阶段管理' },
    ...(hasCodes ? [{ id: 'codes', label: '参与码' }] : []),
    { id: 'members', label: '成员详情' },
    { id: 'audit', label: '操作记录' },
  ]);
  const panelBusy = $derived(Boolean(working || busy));

  $effect(() => {
    if (activeTab === 'codes' && !hasCodes) {
      activeTab = 'overview';
      writeTabToURL('overview');
    }
  });

  onMount(() => {
    if (!auth?.user_id) return;
    writeTabToURL(activeTab);
  });

  async function selectTab(next) {
    if (!VALID_TABS.includes(next)) return;
    if (next === 'codes' && !hasCodes) return;
    if (next !== activeTab) {
      if (!visited.includes(next)) visited = [...visited, next];
      activeTab = next;
      writeTabToURL(next);
      await tick();
    }
  }

  function reportError(requestError, prefix = '') {
    if (requestError?.code === 'version_conflict') {
      conflict = true;
      error = '活动已在其他窗口更新，为避免覆盖最新名单或阶段状态，当前操作没有保存。';
      notify?.(error);
      return;
    }
    const detail = requestError?.message || '操作未完成，请稍后重试。';
    error = prefix ? `${prefix}：${detail}` : detail;
    notify?.(error);
  }

  function reportConflict() {
    conflict = true;
    error = '活动已在其他窗口更新，为避免覆盖最新状态，当前操作没有保存。';
    notify?.(error);
  }

  async function request(run, failurePrefix = '') {
    if (working || busy) return null;
    working = true;
    error = '';
    conflict = false;
    try {
      return await run();
    } catch (requestError) {
      reportError(requestError, failurePrefix);
      return null;
    } finally {
      working = false;
    }
  }

  async function refreshCurrent(silent = false, force = false) {
    if (dirty && !force) {
      notify?.('当前配置还有未保存的修改，请先保存或提交检查');
      return false;
    }
    const updated = await request(async () => {
      const data = await api(`events/${encodeURIComponent(event.id)}/manage`);
      onUpdated?.(data);
      revision += 1;
      return data;
    }, '刷新失败');
    if (updated) {
      dirty = false;
      if (!silent) notify?.('活动数据已刷新');
      return true;
    }
    return false;
  }

  async function mutate(actionName, extra = {}, successText = '操作已完成') {
    return request(async () => {
      const updated = await api(
        `events/${encodeURIComponent(event.id)}/${actionName}`,
        { version: event.version, ...extra },
      );
      if (updated?.id) {
        onUpdated?.(updated);
        revision += 1;
      }
      if (successText) notify?.(successText);
      return updated || true;
    });
  }

  async function saveSettings(form, action) {
    return request(async () => {
      const updated = await api(`events/${encodeURIComponent(event.id)}/${action}`, {
        version: event.version,
        title: form.name.trim(),
        description: form.description.trim(),
        rules: contestRulesFromForm(form),
        template: contestTemplateFromForm(form),
        deadline: Number(form.deadline),
        round_seconds: Math.round(Number(form.days) * 86400),
      });
      onUpdated?.(updated);
      revision += 1;
      dirty = false;
      return updated;
    }, '保存失败');
  }

  async function publishActivity() {
    const updated = await mutate('publish', {}, '活动已发布，提名阶段现已开放');
    if (!updated) return;
    publishOpen = false;
    await selectTab('stages');
  }

  function openPublish() {
    if (dirty) {
      notify?.('请先保存当前配置修改');
      return;
    }
    publishOpen = true;
  }

  async function openShare() {
    shareOpen = true;
    shareCopied = false;
    qr = '';
    try {
      qr = await QRCode.toDataURL(shareURL, {
        width: 300,
        margin: 2,
        errorCorrectionLevel: 'M',
      });
    } catch {
      qr = '';
    }
  }

  async function copyShareLink() {
    try {
      await navigator.clipboard.writeText(shareURL);
      shareCopied = true;
      notify?.('活动链接已复制');
    } catch {
      notify?.('浏览器未允许自动复制，请手动选择链接复制');
    }
  }

  function leaveAdmin() {
    if (dirty) {
      leaveOpen = true;
      return;
    }
    onBack?.();
  }

  function confirmLeave() {
    dirty = false;
    leaveOpen = false;
    onBack?.();
  }
</script>

<div class="ad-console" class:expanded>
  <header class="ad-console-head">
    <div class="ad-console-title">
      <span class="ad-eyebrow">{event.club_name || '主办同好会'} · 活动管理</span>
      <div class="ad-event-line">
        <h1>{event.title}</h1>
        <span class="ad-status-pill is-{status.key}">{status.label}</span>
      </div>
      <p>{event.description || '在这里配置赛制、整理候选名单并推进各阶段。'}</p>
    </div>
    <div class="ad-console-actions">
      {#if event.status === 'draft' && event.rules?.reviewed && !dirty}
        <button type="button" class="ad-pill ad-pill-strong" disabled={panelBusy} onclick={openPublish}>发布活动</button>
      {/if}
      <button type="button" class="ad-pill" disabled={panelBusy} onclick={() => refreshCurrent()}>刷新</button>
      <button type="button" class="ad-pill" onclick={openShare}>活动链接</button>
      <button type="button" class="ad-pill ad-pill-strong" onclick={leaveAdmin}>返回中控</button>
    </div>
  </header>

  <button type="button" class="ad-pill ad-mobile-summary" aria-expanded={expanded} onclick={()=>expanded=!expanded}>{expanded?'收起概况':'活动概况'} {expanded?'−':'+'}</button>
  <div class="ad-context-strip" aria-label="活动概要">
    <span><small>赛制</small><strong>{modeLabel}</strong></span>
    <span><small>参与范围</small><strong>{event.rules?.members_only ? '本会有效成员' : '所有登录用户'}</strong></span>
    <span><small>有效候选</small><strong>{activeCount} {candidateUnit}</strong></span>
    <span>
      <small>当前阶段</small>
      <strong>{currentStage ? `${currentStage.kind==='final' && event.rules.module==='tier'?'偏好排序':currentStage.name} · ${stageState.label}` : (event.status === 'draft' ? '筹备中' : '准备中')}</strong>
    </span>
    <span><small>{event.status === 'completed' ? '最终入选' : '提醒时间'}</small><strong>{event.status === 'completed' ? (event.results?.length || 0) + ' ' + candidateUnit : currentStage?.status === 'ready' ? '开启后生成' : formatDateTime(currentStage?.deadline || event.nomination_deadline)}</strong></span>
  </div>

  <section class="ad-lifecycle-shell" aria-label="活动进度">
    <ol class="ad-lifecycle">
      {#each lifecycle as step, index (step.id)}
        <li class:is-done={step.state === 'done'} class:is-current={step.state === 'current'}>
          <span class="ad-lifecycle-mark">{step.state === 'done' ? '✓' : index + 1}</span>
          <div>
            <strong>{step.label}</strong>
            <small>{step.hint}</small>
          </div>
        </li>
      {/each}
    </ol>
  </section>

  {#if conflict}
    <div class="ad-notice ad-notice-warning" role="alert">
      <div>
        <strong>活动已在其他窗口更新</strong>
        <p>{error}{dirty ? ' 重新加载会放弃本页尚未保存的修改。' : ''}</p>
      </div>
      <button type="button" class="ad-btn ad-btn-small ad-btn-primary" disabled={panelBusy} onclick={() => refreshCurrent(false, true)}>{dirty ? '放弃修改并重新加载' : '重新加载'}</button>
    </div>
  {:else if error}
    <div class="ad-notice ad-notice-warning" role="alert">
      <div>
        <strong>操作未完成</strong>
        <p>{error}</p>
      </div>
      <button type="button" class="ad-btn ad-btn-small ad-btn-quiet" onclick={() => (error = '')}>关闭</button>
    </div>
  {/if}

  <SmoothTabs
    items={tabs}
    value={activeTab}
    onchange={selectTab}
    label="活动管理"
    prefix="ad-tab"
    panelPrefix="ad-panel-"
    className="ad-console-tabs"
  />

  <div class="ad-panels">
    <div
      id="ad-panel-overview"
      class="ad-tab-panel"
      role="tabpanel"
      aria-labelledby="ad-tab-overview"
      tabindex="0"
      hidden={activeTab !== 'overview'}
    >
      <AdminOverview
        eventData={event}
        {api}
        onSave={saveSettings}
        onOpenStages={() => selectTab('stages')}
        onPublish={openPublish}
        {notify}
        busy={panelBusy}
        onDirtyChange={(value) => (dirty = value)}
      />
    </div>

    {#if visited.includes('entries')}
      <div
        id="ad-panel-entries"
        class="ad-tab-panel"
        role="tabpanel"
        aria-labelledby="ad-tab-entries"
        tabindex="0"
        hidden={activeTab !== 'entries'}
      >
        <AdminEntries
          eventData={event}
          {api}
          busy={panelBusy}
          {mutate}
        />
      </div>
    {/if}

    {#if visited.includes('stages')}
      <div
        id="ad-panel-stages"
        class="ad-tab-panel"
        role="tabpanel"
        aria-labelledby="ad-tab-stages"
        tabindex="0"
        hidden={activeTab !== 'stages'}
      >
        <AdminStages
          eventData={event}
          {api}
          busy={panelBusy}
          {mutate}
          onNavigateTab={selectTab}
        />
      </div>
    {/if}

    {#if hasCodes && visited.includes('codes')}
      <div
        id="ad-panel-codes"
        class="ad-tab-panel"
        role="tabpanel"
        aria-labelledby="ad-tab-codes"
        tabindex="0"
        hidden={activeTab !== 'codes'}
      >
        <AdminCodes
          eventData={event}
          {api}
          busy={panelBusy}
          {notify}
          onConflict={reportConflict}
          onChanged={() => (revision += 1)}
        />
      </div>
    {/if}

    {#if activeTab === 'members'}
      <div id="ad-panel-members" class="ad-tab-panel" role="tabpanel" aria-labelledby="ad-tab-members">
        <AdminMembers eventData={event} {api} {revision}/>
      </div>
    {/if}
    {#if visited.includes('audit')}
      <div
        id="ad-panel-audit"
        class="ad-tab-panel"
        role="tabpanel"
        aria-labelledby="ad-tab-audit"
        tabindex="0"
        hidden={activeTab !== 'audit'}
      >
        <AdminAudit eventData={event} {api} {revision} />
      </div>
    {/if}
  </div>
</div>

<AdminModal
  open={publishOpen}
  title="发布并开放提名"
  width="min(560px, calc(100vw - 28px))"
  onClose={() => { if (!panelBusy) publishOpen = false; }}
>
  <div class="ad-modal-form">
    <div class="ad-notice ad-notice-info">
      <div>
        <strong>将公开《{event.title}》并立即开放提名</strong>
        <p>发布后参与者即可进入活动页提交提名。确认提名结果并进入海选前仍可继续调整配置，进入海选后规则自动锁定。</p>
      </div>
    </div>
    <dl class="ad-publish-summary">
      <dt>参与范围</dt>
      <dd>{event.rules?.members_only ? '本会有效成员' : '所有登录用户'}</dd>
      <dt>提名上限</dt>
      <dd>每人最多 {event.rules?.nomination_limit || 12} 项</dd>
      <dt>提名提醒</dt>
      <dd>{formatDateTime(event.nomination_deadline)}</dd>
      <dt>后续赛制</dt>
      <dd>{modeLabel}</dd>
    </dl>
  </div>
  {#snippet footer()}
    <button type="button" class="ad-btn" disabled={panelBusy} onclick={() => (publishOpen = false)}>暂不发布</button>
    <button type="button" class="ad-btn ad-btn-primary" disabled={panelBusy} onclick={publishActivity}>
      {panelBusy ? '正在发布…' : '确认发布'}
    </button>
  {/snippet}
</AdminModal>

<AdminModal
  open={shareOpen}
  title="活动参与链接"
  width="min(480px, calc(100vw - 28px))"
  onClose={() => (shareOpen = false)}
>
  <div class="ad-share-dialog">
    {#if qr}
      <img src={qr} alt="活动参与二维码"/>
    {:else}
      <div class="ad-qr-placeholder" role="status">正在生成二维码…</div>
    {/if}
    <p class="ad-field-note">
      {event.status === 'draft'
        ? '活动发布后，该链接和二维码才会公开显示参与页面。'
        : '链接与二维码只包含公共参与入口。'}
    </p>
    <label class="ad-field">
      <span>参与链接</span>
      <input readonly value={shareURL} onfocus={(inputEvent) => inputEvent.currentTarget.select()}/>
    </label>
  </div>
  {#snippet footer()}
    <button type="button" class="ad-btn" onclick={copyShareLink}>{shareCopied ? '已复制' : '复制链接'}</button>
    <button type="button" class="ad-btn ad-btn-primary" onclick={() => (shareOpen = false)}>关闭</button>
  {/snippet}
</AdminModal>

<AdminModal
  open={leaveOpen}
  title="还有未保存的配置修改"
  width="min(480px, calc(100vw - 28px))"
  onClose={() => (leaveOpen = false)}
>
  <div class="ad-confirm-copy">
    <p>返回活动中控后，本次尚未保存的规则修改不会保留。</p>
  </div>
  {#snippet footer()}
    <button type="button" class="ad-btn" onclick={() => (leaveOpen = false)}>继续编辑</button>
    <button type="button" class="ad-btn ad-btn-danger" onclick={confirmLeave}>放弃修改并返回</button>
  {/snippet}
</AdminModal>
