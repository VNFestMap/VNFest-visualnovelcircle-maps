<script>
  import {unitName} from '../presentation.js';
  import { onMount } from 'svelte';
  import EntryImage from '../components/EntryImage.svelte';
  import AdminModal from './AdminModal.svelte';
  import {
    activeEntries, entryMap, formatDateTime, formatRemaining, fromLocalInput,
    getCurrentStage, getStageStatus, stageProgress, toLocalInput,
  } from './adminModel.js';

  let { eventData, api, busy = false, mutate, onNavigateTab } = $props();

  let clock = $state(Date.now() / 1000);
  let dialog = $state('');
  let deadlineInput = $state('');
  let orderedIds = $state([]);
  let decisions = $state({});
  let preview = $state(null);
  let expandedUnits = $state({});
  let previewLoading = $state(false);
  let previewError = $state('');

  onMount(() => {
    const timer = window.setInterval(() => (clock = Date.now() / 1000), 1000);
    return () => window.clearInterval(timer);
  });

  const stage = $derived(getCurrentStage(eventData));
  const entries = $derived(entryMap(eventData));
  const status = $derived(getStageStatus(eventData, stage, clock));
  const activeCount = $derived(activeEntries(eventData).length);
  const requiredCount = $derived(Math.max(eventData.rules.count, eventData.rules.max_select * (eventData.rules.pools || 1)));
  const missingCount = $derived(Math.max(0, requiredCount - activeCount));
  const progress = $derived(stageProgress(stage));
  const otherStages = $derived((eventData.stages || []).filter((item) => item.id !== eventData.current));
  const ballotCount = $derived(
    (stage?.units || []).reduce((sum, unit) => sum + Object.keys(unit.ballots || {}).length, 0),
  );
  const canSettle = $derived(Boolean(
    stage?.status === 'open' && eventData.status === 'active',
  ));
  const missingVotes = $derived((stage?.units || []).filter(unit =>
    unit.entries.length > 1 && !Object.keys(unit.ballots || {}).length
  ).length);
  const canAdjustDeadline = $derived(Boolean(
    stage && ['open', 'tie'].includes(stage.status) && ['active', 'paused'].includes(eventData.status),
  ));
  let picked=$state(''),dragging=$state(''),over=$state('');
  function isMatchStage(stageRef) {
    return eventData.type === 'moe' && eventData.rules.module === 'bracket' && stageRef?.kind !== 'qualify';
  }
  const bracketMatch=$derived(Boolean(stage && isMatchStage(stage)));
  const editableGroups=$derived(stage?.status==='ready' && eventData.status==='active' && (eventData.rules.module==='bracket' || stage.units.length>1 || (stage.kind==='final' && eventData.rules.module==='tier')));
  const tierStage=$derived(stage?.kind==='final' && eventData.rules.module==='tier');
  const emptyPools=$derived((stage?.kind==='qualify'||tierStage) && stage.status==='open' && eventData.status==='active' && !ballotCount);
  $effect(()=>{eventData.version; picked='';dragging='';over=''});
  async function swap(a,b){
    picked='';dragging='';over='';
    if(!editableGroups||busy||a===b)return;
    const ids=stage.units.filter(u=>!u.group_vote).flatMap(u=>u.entries);
    const i=ids.indexOf(a),j=ids.indexOf(b);
    if(i<0||j<0)return;
    [ids[i],ids[j]]=[ids[j],ids[i]];
    await mutate('reorder',{ids},bracketMatch?'已交换对阵并保存':'已交换条目并保存');
  }
  const modalTitleMap = {
    unstart:'退回待开启',
    open: '开启当前阶段',
    pause: '暂停活动',
    resume: '恢复活动',
    deadline: '调整本轮提醒时间',
    reorder: '调整本轮顺序',
    settle: '手动截止与结算预览',
    adjudicate: '平票裁定',
  };
  const dialogTitle=$derived(dialog==='reorder' ? (bracketMatch?'调整本轮对阵':'调整本轮顺序') : (modalTitleMap[dialog] || '阶段管理'));
  const modalOkTextMap = $derived({
    open: '确认开启',
    unstart:'确认退回',
    pause: '确认暂停',
    resume: '确认恢复',
    deadline: '保存提醒时间',
    reorder: bracketMatch ? '保存对阵' : '保存顺序',
    settle: preview?.ties?.length
      ? (stage?.kind === 'runoff' ? '确认结果并处理平票' : '确认截止并生成加赛')
      : '确认截止并结算',
    adjudicate: '确认裁定',
  });
  const modalOkDisabled = $derived.by(() => {
    if (dialog === 'pause' || dialog === 'resume') return false;
    if (dialog === 'deadline') return !deadlineInput || !fromLocalInput(deadlineInput);
    if (dialog === 'reorder') return !orderedIds.length;
    if (dialog === 'settle') {
      return previewLoading || Boolean(previewError) || !preview;
    }
    if (dialog === 'adjudicate') return !Object.keys(decisions).length;
    return busy;
  });

  function entryName(id) {
    return entries.get(id)?.title || '条目不可用';
  }

  function moveItem(list, index, delta) {
    const nextIndex = index + delta;
    if (nextIndex < 0 || nextIndex >= list.length) return list;
    const next = [...list];
    [next[index], next[nextIndex]] = [next[nextIndex], next[index]];
    return next;
  }

  function scoreLabel(unit, score, context = stage) {
    if (!score) return '';
    if (context?.kind==='final' && eventData.rules.module==='tier' && unit.entries.length===48) return score.total+' 分'+(context.rules?.tier_countback?` · S ${score.s_count||0} / A ${score.a_count||0}`:'');
    if (unit.score_mode) {
      return score.count ? `${(score.total / score.count).toFixed(2)} 分` : '暂无评分';
    }
    return `${score.total} 票`;
  }

  function unitGroups(unit, stageRef, rules) {
    const orderedIds = (unit.results || []).length
      ? unit.results.map((item) => item.entry)
      : (unit.entries || []);
    const isTierGrouped = stageRef.kind === 'final'
      && rules?.module === 'tier'
      && (unit.entries || []).length === 48
      && !(unit.results || []).length;
    return {
      isTierGrouped,
      chunks: isTierGrouped
        ? Array.from({ length: 4 }, (_, index) => unit.entries.slice(index * 12, index * 12 + 12))
        : [orderedIds],
    };
  }

  function resetDialog() {
    dialog = '';
    preview = null;
    previewError = '';
    previewLoading = false;
  }

  function closeDialog() {
    if (busy) return;
    resetDialog();
  }

  function openSimpleDialog(next) {
    dialog = next;
  }

  function openDeadlineDialog() {
    deadlineInput = toLocalInput(stage.deadline || Math.floor(Date.now() / 1000) + eventData.round_seconds);
    dialog = 'deadline';
  }

  function openReorderDialog() {
    orderedIds = (stage?.units || []).filter((unit) => !unit.group_vote).flatMap((unit) => unit.entries || []);
    dialog = 'reorder';
  }

  async function openPreview() {
    if (stage.kind === 'nomination' && missingCount) {
      onNavigateTab?.('entries');
      return;
    }
    dialog = 'settle';
    preview = null;
    previewError = '';
    previewLoading = true;
    try {
      preview = await api(`events/${encodeURIComponent(eventData.id)}/preview`);
      if(preview.version && preview.version!==eventData.version) previewError='活动数据已更新，请关闭弹窗并刷新后重新预览。';
    } catch (error) {
      previewError = error?.message || '结算预览暂时不可用';
    } finally {
      previewLoading = false;
    }
  }

  function openAdjudicate() {
    decisions = Object.fromEntries(
      (stage?.units || []).map((unit) => [unit.id, [...(unit.entries || [])]]),
    );
    dialog = 'adjudicate';
  }

  async function completeAction(action, extra, successText) {
    const result = await mutate(action, extra, successText);
    if (result) resetDialog();
    return result;
  }

  async function submitModal() {
    if (modalOkDisabled) return;
    if(dialog==='unstart'){await completeAction('unstart',{stage_id:stage.id},'已退回待开启，可调整分组')} else if (dialog === 'open') {
      await completeAction('open', {}, '当前阶段已开启，开始接收有效记录');
    } else if (dialog === 'pause' || dialog === 'resume') {
      await completeAction(
        dialog,
        {},
        dialog === 'pause' ? '活动已暂停' : '活动已恢复',
      );
    } else if (dialog === 'deadline') {
      await completeAction(
        'deadline',
        { deadline: fromLocalInput(deadlineInput), stage_id: stage.id },
        '提醒时间已调整',
      );
    } else if (dialog === 'reorder') {
      await completeAction('reorder', { ids: orderedIds }, '本轮顺序已调整');
    } else if (dialog === 'settle') {
      await completeAction(
        'confirm',
        { stage_id: stage.id, version: preview.version || eventData.version },
        stage.kind==='runoff' && preview?.ties?.length ? '已记录加赛结果，请进行平票裁定' : preview?.ties?.length ? '已手动截止，并生成平票加赛' : '已手动截止并结算，阶段已推进',
      );
    } else if (dialog === 'adjudicate') {
      await completeAction('confirm', { decisions }, '平票裁定已确认');
    }
  }
</script>

{#snippet unitBlock(unit, stageRef, rules, compact = false)}
  {@const grouped = unitGroups(unit, stageRef, rules)}
  {@const resultMap = new Map((unit.results || []).map((item) => [item.entry, item]))}
  <section class="ad-unit-card" class:is-compact={compact}>
    <header class="ad-unit-head">
      <div>
        <strong>{unitName(stageRef,unit,eventData.stages)}</strong>
        <span>{unit.group_vote
          ? `${(unit.entries || []).length} 名角色 · ${unit.take < (unit.entries || []).length ? `选出 ${unit.take} 名` : '排位投票'}`
          : isMatchStage(stageRef)
            ? `${(unit.entries || []).length} 名角色 · ${(unit.entries || []).length === 1 ? '轮空晋级' : '胜者晋级'}`
            : eventData.type === 'moe'
              ? `${(unit.entries || []).length} 名角色 · 晋级 ${unit.take} 名`
              : `${(unit.entries || []).length} 项条目 · 晋级 ${unit.take} 项`}</span>
      </div>
      <button class="ad-btn ad-btn-small ad-unit-toggle" type="button" aria-expanded={!!expandedUnits[unit.id]} onclick={()=>expandedUnits[unit.id]=!expandedUnits[unit.id]}>{expandedUnits[unit.id]?'收起':'查看名单'}</button>
      <span class="ad-tag">{unit.group_vote ? '排位投票' : unit.score_mode ? '评分汇总' : '票数汇总'}</span>
    </header>
    <div class="ad-unit-groups" class:is-expanded={expandedUnits[unit.id]} class:is-four={grouped.isTierGrouped}>
      {#each grouped.chunks as ids, chunkIndex}
        <div class="ad-unit-group">
          {#if grouped.isTierGrouped}<small>{'ABCD'[chunkIndex]} 组 · 12 项</small>{/if}
          <div class="ad-unit-entry-list">
            {#each ids as id, index (id)}
              {@const entry = entries.get(id)}
              {@const result = resultMap.get(id)}
              <div class="ad-unit-entry" class:swap-target={over===id||picked===id}>
                {#if editableGroups && stageRef.id===stage.id && !unit.group_vote}
                  <button type="button" class="swap-hit" draggable="true" disabled={busy}
                    aria-label={(isMatchStage(stageRef)?'交换对阵 · ':'交换条目 · ')+entryName(id)} aria-pressed={picked===id}
                    onclick={()=>picked?swap(picked,id):picked=id}
                    ondragstart={e=>{dragging=id;e.dataTransfer.setData('text/plain',id);e.dataTransfer.effectAllowed='move'}}
                    ondragover={e=>{if(dragging){e.preventDefault();over=id}}}
                    ondragleave={()=>over=''}
                    ondrop={e=>{e.preventDefault();if(dragging)swap(dragging,id)}}
                    ondragend={()=>{dragging='';over=''}}><span aria-hidden="true">⠿</span></button>
                {/if}
                <span class="ad-unit-rank" class:is-qualified={result && result.position <= unit.take}>
                  {result
                    ? (unit.group_vote && unit.start_rank
                        ? (result.position <= unit.take ? unit.start_rank + result.position - 1 : '—')
                        : result.position)
                    : (unit.group_vote && unit.start_rank && index >= unit.take ? '—' : index + 1)}
                </span>
                <EntryImage
                  entry={entry || { title: '条目不可用' }}
                  variant="list-thumb"
                  preview={false}
                />
                <div>
                  <strong>{entry?.title || '条目不可用'}</strong>
                  {#if result}<small>{scoreLabel(unit, result, stageRef)}</small>{/if}
                </div>
              </div>
            {/each}
          </div>
        </div>
      {/each}
    </div>
  </section>
{/snippet}

<div class="ad-panel" data-panel="stages">
  <div class="ad-panel-head">
    <div>
      <span class="ad-eyebrow">活动推进</span>
      <h2>阶段管理</h2>
      <p>按阶段开启投票、检查名单、预览结算并确认晋级结果。</p>
    </div>
    {#if stage}
      <div class="ad-summary-inline">
        <span><b>{activeCount}</b> {eventData.type==='moe' ? '名' : '项'}当前候选</span>
        {#if stage.kind!=='nomination'}
          <span><b>{ballotCount}</b> {bracketMatch ? '份有效选票' : '份分组选票'}</span>
          <span><b>{progress.total}</b> 个{bracketMatch ? '对阵或投票场次' : '投票单元'}</span>
        {/if}
      </div>
    {/if}
  </div>

  {#if !stage}
    <div class="ad-empty">
      <strong>{eventData.status === 'draft'
        ? '活动尚未发布。请先在“概览与配置”中提交检查并发布活动。'
        : '当前活动还没有可管理的阶段。'}</strong>
    </div>
  {:else}
    <section class="ad-stage-hero">
      <div class="ad-stage-hero-main">
        <div class="ad-stage-kicker">
          <span>当前阶段</span>
          <span class="ad-status-pill is-{status.key}">{status.label}</span>
        </div>
        <h3>{tierStage?'偏好排序':stage.name}</h3>
        <div class="ad-stage-time">
          <span>{stage.status === 'ready'
            ? '尚未开始，开启后生成提醒时间'
            : stage.deadline ? `提醒时间 ${formatDateTime(stage.deadline)}` : '未设置提醒时间'}</span>
          {#if stage.status === 'open' && eventData.status === 'active' && stage.deadline}
            <strong>{clock < stage.deadline ? `距提醒 ${formatRemaining(stage.deadline, clock)}` : '提醒时间已到 · 仍可继续收票'}</strong>
          {/if}
        </div>
      </div>
      <div class="ad-stage-actions">
        {#if stage.status === 'ready' && eventData.status === 'active'}
          <button type="button" class="ad-btn ad-btn-primary" disabled={busy} onclick={() => openSimpleDialog('open')}>开启本轮</button>
        {/if}
        {#if emptyPools}
          <button type="button" class="ad-btn" disabled={busy} onclick={()=>openSimpleDialog('unstart')}>退回调整分组</button>
        {:else if canSettle && !missingVotes}
          <button type="button" class="ad-btn ad-btn-primary" disabled={busy} onclick={openPreview}>{stage.kind === 'nomination' && missingCount ? '补充候选' : '手动截止并结算'}</button>
        {/if}
        {#if eventData.status === 'active'}
          <button type="button" class="ad-btn" disabled={busy} onclick={() => openSimpleDialog('pause')}>暂停活动</button>
        {/if}
        {#if eventData.status === 'paused'}
          <button type="button" class="ad-btn ad-btn-primary" disabled={busy} onclick={() => openSimpleDialog('resume')}>恢复活动</button>
        {/if}
        {#if canAdjustDeadline}<button type="button" class="ad-btn" disabled={busy} onclick={openDeadlineDialog}>调整提醒</button>{/if}
        {#if stage.status === 'ready' && eventData.status === 'active'}
          <button type="button" class="ad-btn" disabled={busy} onclick={openReorderDialog}>{bracketMatch ? '调整对阵' : '调整顺序'}</button>
        {/if}
        {#if stage.kind === 'runoff' && ['open', 'tie'].includes(stage.status) && !missingVotes && eventData.status === 'active'}
          <button type="button" class="ad-btn ad-btn-danger" disabled={busy} onclick={openAdjudicate}>平票裁定</button>
        {/if}
      </div>
    </section>

    {#if eventData.status === 'paused'}
      <div class="ad-notice ad-notice-warning" role="status">
        <div>
          <strong>活动当前已暂停</strong>
          <p>参与者暂时不能提交新的选择。已有记录会保留，恢复后可继续处理。</p>
        </div>
      </div>
    {/if}

    {#if stage.kind === 'nomination'}
      <section class="ad-stage-note">
        <div>
          <span>01</span>
          <div>
            <h3>有效候选 {activeCount} / {requiredCount} {eventData.type === 'moe' ? '名' : '项'}</h3>
            {#if missingCount}<p>还差 {missingCount} {eventData.type === 'moe' ? '名' : '项'}。可补充条目，或在概览与配置中调整海选规则。</p>{/if}
            <p>
              开启海选前请先排除无效候选、核对重复提名。确认结算后名单锁定，按名单顺序蛇形分成
              {eventData.rules?.pools === 4 ? '四组' : '两组'}，核对分组后即可开启海选。
            </p>
          </div>
        </div>
        <button type="button" class="ad-btn ad-btn-primary" onclick={() => onNavigateTab?.('entries')}>整理候选名单</button>
      </section>
    {:else}
      {#if canSettle && missingVotes && !emptyPools}
        <div class="ad-notice ad-notice-info" role="status">
          还有 {missingVotes} 个投票单元未收到选票。每个单元至少收到一份选票后即可手动截止并结算；当前可继续收票或暂停活动。
        </div>
      {:else if emptyPools}
        <div class="ad-notice ad-notice-info"><div><strong>尚未收到{tierStage?'偏好排序':'海选'}选票</strong><p>参与者完成所有组并统一提交后即可结算。当前可退回调整分组。</p></div></div>
      {/if}
      <section class="ad-units-section">
        <div class="ad-section-head">
          <div>
            <h3>{bracketMatch ? '本轮对阵与名单' : '本轮分组与名单'}</h3>
            <p>{progress.text}</p>
          </div>
        </div>
        {#if editableGroups}
          <div class="swap-tip" aria-live="polite">{busy?'正在保存…':picked?`已选「${entryName(picked)}」，再选${bracketMatch?'一名角色':'一项'}交换`:bracketMatch?'拖动到另一名角色上交换对阵位置，或依次点选两名角色。交换后自动保存。':'拖动到另一部条目上互换位置，或依次点选两部。交换后自动保存。'}
            {#if picked}<button type="button" class="ad-btn ad-btn-small" onclick={()=>picked=''}>取消</button>{/if}
          </div>
        {/if}
        <div class="ad-units-grid" class:is-single={(stage.units || []).length === 1}>
          {#each stage.units || [] as unit (unit.id)}
            {@render unitBlock(unit, stage, eventData.rules)}
          {/each}
        </div>
      </section>
    {/if}
  {/if}

  {#if eventData.status === 'completed' && (eventData.results || []).length > 0}
    <section class="ad-results-section">
      <div class="ad-section-head">
        <div>
          <span class="ad-eyebrow">最终结果</span>
          <h3>{eventData.rules.module === 'direct' ? '入选条目' : '最终排名'}</h3>
          <p>{eventData.rules.module === 'direct' ? '按海选分组和组内得票顺序展示。' : '按决选结果展示。'}</p>
        </div>
      </div>
      <div class="ad-final-results">
        {#each eventData.results as id, index (id)}
          {@const entry = entries.get(id)}
          <div class="ad-final-result">
            {#if eventData.rules.module !== 'direct'}<span class="ad-final-rank">{index + 1}</span>{/if}
            <EntryImage entry={entry || { title: '条目不可用' }} variant="list-thumb" preview={false} />
            <div>
              <strong>{entry?.title || '条目不可用'}</strong>
              {#if entry?.original && entry.original !== entry.title}<small>{entry.original}</small>{/if}
            </div>
          </div>
        {/each}
      </div>
    </section>
  {/if}

  {#if otherStages.length > 0}
    <section class="ad-history-section">
      <div class="ad-section-head">
        <div>
          <h3>历史阶段</h3>
          <p>已结算的轮次会保留结果快照与晋级顺序。</p>
        </div>
      </div>
      <div class="ad-history-list">
        {#each otherStages as item (item.id)}
          {@const itemStatus = getStageStatus(eventData, item, clock)}
          <details>
            <summary>
              <strong>{item.name}</strong>
              <span>{itemStatus.label}{item.deadline ? ' · 提醒 ' + formatDateTime(item.deadline) : ''}</span>
            </summary>
<div class="ad-units-grid" class:is-single={(item.units || []).length === 1}>
              {#each item.units || [] as unit (unit.id)}
                {@render unitBlock(unit, item, item.rules || eventData.rules, true)}
              {/each}
            </div>
          </details>
        {/each}
      </div>
    </section>
  {/if}
</div>

<AdminModal
  open={Boolean(dialog)}
  title={dialogTitle}
  width={dialog === 'settle' ? 'min(840px, calc(100vw - 24px))' : dialog === 'reorder' || dialog === 'adjudicate' ? 'min(640px, calc(100vw - 24px))' : 'min(520px, calc(100vw - 28px))'}
  onClose={closeDialog}
>
  {#if dialog==='unstart'}
    <p>退回后将停止收票，未提交的进度会失效。调整分组后请重新开启本轮。</p>
  {:else if dialog === 'open'}
    <div class="ad-notice ad-notice-info">
      <div>
        <strong>确认开启当前阶段？</strong>
        <p>开启后立即接收提交，并按本轮提醒时长生成提醒时间。提醒不会自动截止，本轮仍需由管理员手动截止并结算。</p>
      </div>
    </div>
  {:else if dialog === 'pause' || dialog === 'resume'}
    <div class="ad-modal-form">
      <div class="ad-notice {dialog === 'pause' ? 'ad-notice-warning' : 'ad-notice-info'}">
        <div><strong>{dialog === 'pause' ? '暂停后参与者暂时不能提交' : '恢复后继续当前阶段，提醒时间保持不变'}</strong></div>
      </div>
    </div>
  {:else if dialog === 'deadline'}
    <div class="ad-modal-form">
      <p>提醒时间仅用于提示，到点后不会自动截止、锁定阶段或阻止提交。</p>
      <label class="ad-field">
        <span>提醒时间</span>
        <input
          type="datetime-local"
          value={deadlineInput}
          oninput={(event) => (deadlineInput = event.currentTarget.value)}
        />
      </label>
      <p class="ad-field-note">如需结束本轮，请在阶段管理中手动截止并结算。</p>
    </div>
  {:else if dialog === 'reorder'}
    <div class="ad-modal-form">
      <p>按下列顺序依次分配到当前轮次的分组或对阵。仅尚未开启且没有有效记录的轮次可以调整。</p>
      <div class="ad-sort-list">
        {#each orderedIds as id, index (id)}
          <div class="ad-sort-row">
            <span class="ad-sort-index">{index + 1}</span>
            <strong>{entryName(id)}</strong>
            <div class="ad-action-row">
              <button
                type="button"
                class="ad-btn ad-btn-small ad-btn-quiet"
                aria-label={`${entryName(id)}上移`}
                disabled={index === 0}
                onclick={() => (orderedIds = moveItem(orderedIds, index, -1))}
              >↑</button>
              <button
                type="button"
                class="ad-btn ad-btn-small ad-btn-quiet"
                aria-label={`${entryName(id)}下移`}
                disabled={index === orderedIds.length - 1}
                onclick={() => (orderedIds = moveItem(orderedIds, index, 1))}
              >↓</button>
            </div>
          </div>
        {/each}
      </div>
    </div>
  {:else if dialog === 'settle'}
    {#if previewLoading}
      <div class="ad-loading" role="status">正在读取结算预览…</div>
    {:else if previewError}
      <div class="ad-notice ad-notice-warning">
        <div><strong>暂时无法生成结算预览</strong><p>{previewError}</p></div>
        <button type="button" class="ad-btn ad-btn-small" onclick={openPreview}>重试</button>
      </div>
    {:else if preview}
      <div class="ad-settle-preview">
        <strong>确认后将立即手动截止{tierStage?'偏好排序':stage.name}，停止继续收票并进入结算。</strong>
        {#if stage.kind==='nomination'}<strong>有效候选 {activeCount} {eventData.type==='moe'?'名':'项'} · 海选 {eventData.rules.pools || 1} 组 · 晋级 {eventData.rules.count} {eventData.type==='moe'?'名':'项'}</strong>{/if}
        <div class="ad-notice {preview.ties?.length ? 'ad-notice-warning' : 'ad-notice-info'}">
          <div>
            <strong>预览不会立即推进阶段</strong>
            <p>{preview.ties?.length
              ? '检测到平票。确认后会先生成平票加赛；加赛结束后由管理员手动截止，若仍平票可使用“平票裁定”。'
              : '确认后会立即停止收票，保存本轮结果，并生成下一阶段或完成活动。'}</p>
          </div>
        </div>
        {#each preview.ties || [] as tie, index (`${tie.unit}-${index}`)}
          <div class="ad-notice ad-notice-warning">
            <div>
              <strong>平票：{tie.entries.map(entryName).join(' / ')}</strong>
              <p>需要确定 {tie.need} 个名额</p>
            </div>
          </div>
        {/each}
        {#each stage?.units || [] as unit (unit.id)}
          <section class="ad-settle-unit">
            <h4>{unitName(stage,unit,eventData.stages)} <small>{isMatchStage(stage) ? '记录胜者与名次' : `晋级 ${unit.take} 项`}</small></h4>
            <div class="ad-settle-rows">
              {#each preview.rankings?.[unit.id] || [] as row (row.entry)}
                <div class="ad-settle-row">
                  <span class="ad-unit-rank" class:is-qualified={row.position <= unit.take}>{row.position}</span>
                  <strong>{entryName(row.entry)}</strong>
                  <small>{scoreLabel(unit, row)} · {row.count} 份记录</small>
                </div>
              {/each}
            </div>
          </section>
        {/each}
        {#if stage?.kind === 'runoff' && (preview.ties || []).length > 0}
          <div class="ad-notice ad-notice-warning">
            <div>
              <strong>加赛仍然平票</strong>
              <p>确认后将把本轮标记为待裁定；随后可使用“平票裁定”为平票条目给出完整顺序。</p>
            </div>
          </div>
        {/if}
      </div>
    {/if}
  {:else if dialog === 'adjudicate'}
    <div class="ad-modal-form">
      <div class="ad-notice ad-notice-warning">
        <div>
          <strong>仅在加赛仍平票时裁定</strong>
          <p>请将下列条目调整为你确认的完整名次。确认后生效。</p>
        </div>
      </div>
      {#each stage?.units || [] as unit (unit.id)}
        <section class="ad-adjudicate-unit">
          <h4>{unitName(stage,unit,eventData.stages)}</h4>
          <div class="ad-sort-list">
            {#each decisions[unit.id] || [] as id, index (id)}
              <div class="ad-sort-row">
                <span class="ad-sort-index">{index + 1}</span>
                <strong>{entryName(id)}</strong>
                <div class="ad-action-row">
                  <button
                    type="button"
                    class="ad-btn ad-btn-small ad-btn-quiet"
                    aria-label={`${entryName(id)}上移`}
                    disabled={index === 0}
                    onclick={() => (decisions = {
                      ...decisions,
                      [unit.id]: moveItem(decisions[unit.id] || [], index, -1),
                    })}
                  >↑</button>
                  <button
                    type="button"
                    class="ad-btn ad-btn-small ad-btn-quiet"
                    aria-label={`${entryName(id)}下移`}
                    disabled={index === (decisions[unit.id] || []).length - 1}
                    onclick={() => (decisions = {
                      ...decisions,
                      [unit.id]: moveItem(decisions[unit.id] || [], index, 1),
                    })}
                  >↓</button>
                </div>
              </div>
            {/each}
          </div>
        </section>
      {/each}
    </div>
  {/if}
  {#snippet footer()}
    <button type="button" class="ad-btn" disabled={busy} onclick={closeDialog}>取消</button>
    <button
      type="button"
      class="ad-btn ad-btn-primary"
      disabled={busy || modalOkDisabled}
      onclick={submitModal}
    >{busy ? '正在处理…' : (modalOkTextMap[dialog] || '确认')}</button>
  {/snippet}
</AdminModal>
