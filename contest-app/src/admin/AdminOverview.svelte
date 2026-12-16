<script>
  import { untrack } from 'svelte';
  import AdminModal from './AdminModal.svelte';
  import {
    CONTEST_MODE_GUIDES, CONTEST_MODES, contestFormFromEvent, contestRulesLocked, contestTemplateFromForm,
    fromLocalInput, toLocalInput, validateContestForm,
  } from './adminModel.js';
  import {CHIBI_LIBRARY, WALLPAPER_LIBRARY, DEFAULT_EMBLEM, DEFAULT_ACCENT, resolveContestTemplate} from '../contest-template.js';

  let {
    eventData, api = null, onSave, onOpenStages, onPublish, notify, busy = false, onDirtyChange,
  } = $props();

  let form = $state(contestFormFromEvent(eventData));
  let dirty = $state(false);
  let saving = $state('');
  let uploading = $state('');
  let schemeOpen = $state(false);
  let modeGuideOpen = $state(false);
  let guideMode = $state('tier');

  $effect(() => {
    const id = eventData.id;
    const version = eventData.version;
    if (!id || version === undefined) return;
    untrack(() => {
      form = contestFormFromEvent(eventData);
      dirty = false;
    });
  });

  $effect(() => {
    onDirtyChange?.(dirty);
  });

  const locked = $derived(contestRulesLocked(eventData));
  const editableActive = $derived(!locked && eventData.status !== 'draft');
  const validation = $derived(validateContestForm(form, eventData.id));
  const reviewedDraft = $derived(eventData.status === 'draft' && Boolean(eventData.rules?.reviewed));
  const pools = $derived(Number(form.pools) || 0);
  const take = $derived(Number(form.take) || 0);
  const count = $derived(pools * take);
  const minimum = $derived(Number(form.minimum) || 0);
  const maximum = $derived(Number(form.maximum) || 0);
  const bracket=$derived(form.module==='bracket');
  const unitLabel=$derived(bracket?'名':'部');
  const mode = $derived(bracket?{symbol:'1v1',name:'角色淘汰赛'}:CONTEST_MODES[form.module] || CONTEST_MODES.tier);
  const draftTemplate = $derived(resolveContestTemplate({
    id: eventData.id, type:eventData.type,
    title: form.name || eventData.title,
    club_name: eventData.club_name,
    club_logo: eventData.club_logo,
    template: contestTemplateFromForm(form),
  }));
  const guide = $derived(CONTEST_MODE_GUIDES[guideMode] || CONTEST_MODE_GUIDES.tier);
  const guideCount = $derived(
    guideMode === 'tier'
      ? 48
      : guideMode === 'direct'
        ? 12
        : count >= 16 && count % 4 === 0
          ? count
          : 48,
  );
  const guidePools = $derived(pools || 2);
  const guideTake = $derived(guideCount / guidePools);
  const switchingMode = $derived(!locked && guideMode !== form.module);
  const minCandidates = $derived(Math.max(count, maximum * pools));

  const modePreview = $derived(
    bracket ? '32 强 → 16 强 → 八强 → 半决赛 → 决赛与排位' :
    form.module === 'tier'
      ? `${count} ${unitLabel} · 四组比较 · 前十二`
      : form.module === 'classic'
        ? `${count} ${unitLabel} · 四组各取前三 · 十二强决选`
        : '各组按票数 · 直接产生十二器',
  );
  const modeNote = $derived(
    bracket ? '决赛阶段同时进行决赛、季军赛与排位投票：十六强落败者产生第 9–12 名，八强落败者产生第 5–8 名。' :
    form.module === 'tier'
      ? '每组 12 部偏好排序，每档 3 部；S、A、B、C 分别计 4、3、2、1 分。'
      : form.module === 'classic'
        ? '正式阶段先分四组，每组前三名晋级；十二强再按所选方式统一决选。'
        : '海选确认后直接产生最终十二部作品，不再开启正式投票阶段。',
  );

  function update(patch) {
    if (locked) return;
    form = { ...form, ...patch };
    dirty = true;
  }

  function changeMode(module) {
    if (locked || !CONTEST_MODES[module]) return;
    const currentPools = Number(form.pools) || 2;
    const currentCount = (Number(form.take) || 0) * currentPools;
    const nextCount = module === 'tier'
      ? 48
      : module === 'direct'
        ? 12
        : currentCount >= 16 && currentCount % 4 === 0
          ? currentCount
          : 48;
    update({ module, take: nextCount / currentPools });
  }

  function setHeroImage(index, value) {
    const next = [...(form.heroImages || ['', '', ''])];
    next[index] = value;
    const selected = next.filter(Boolean);
    update({ heroImages: [...selected, '', '', ''].slice(0, 3) });
  }

  async function uploadTemplateAsset(file, slot) {
    if (!file || !api || uploading || busy || locked) return;
    if (!/^image\/(?:png|jpeg|gif|webp)$/.test(file.type)) {
      notify?.('仅支持 PNG、JPEG、WebP 或 GIF 图片');
      return;
    }
    uploading = slot;
    try {
      const payload = new FormData();
      payload.append('file', file);
      const result = await api(`uploads?event_id=${encodeURIComponent(eventData.id)}`, payload, 'POST');
      if (!result?.url) throw new Error('上传未返回图片地址');
      if (slot.startsWith('hero:')) {
        setHeroImage(Number(slot.split(':')[1]), result.url);
      } else {
        update({ [slot]: result.url });
      }
      notify?.('模板图片已上传，保存配置后生效');
    } catch (failure) {
      notify?.(failure?.message || '图片上传失败，请稍后重试');
    } finally {
      uploading = '';
    }
  }

  async function save(action) {
    if (locked || validation.error || saving || busy) return;
    saving = action;
    const updated = await onSave?.(form, action);
    saving = '';
    if (!updated) return;
    dirty = false;
    if (editableActive) {
      notify?.('配置已保存并立即生效');
    } else if (action === 'review') {
      notify?.('配置已通过检查，可以在本页发布并开放提名');
    } else {
      notify?.(updated.rules?.reviewed ? '修改已保存，请重新提交检查' : '草稿已保存');
    }
  }

  function openModeGuide() {
    guideMode = form.module || 'tier';
    modeGuideOpen = true;
  }

  function applyGuideMode() {
    if (!switchingMode) return;
    changeMode(guideMode);
    modeGuideOpen = false;
    notify?.(`已选用「${CONTEST_MODES[guideMode].name}」，保存后生效`);
  }
</script>

{#if locked}
  <div class="ad-notice ad-notice-info" role="note">
    <div>
      <strong>活动已进入后续阶段，当前配置已锁定</strong>
      <p>名单整理、阶段开启和结果确认请在本活动中控的对应页面完成。</p>
    </div>
    <button type="button" class="ad-btn ad-btn-primary" onclick={onOpenStages}>前往阶段管理</button>
  </div>
{:else if editableActive}
  <div class="ad-notice ad-notice-info" role="note">
    <div>
      <strong>提名阶段尚未结束，配置可继续调整</strong>
      <p>保存后立即生效；确认提名结果并进入海选后，当前配置将自动锁定。</p>
    </div>
    <button type="button" class="ad-btn ad-btn-quiet" onclick={onOpenStages}>前往阶段管理</button>
  </div>
{/if}

{#snippet templateAssetField(label, slot, value, onvalue, hint = '')}
  {@const badge = slot === 'emblem'}
  {@const landscape = slot.startsWith('hero:')}
  {@const library = landscape ? WALLPAPER_LIBRARY : CHIBI_LIBRARY}
  {@const stageKey = slot.slice('stageArt'.length).toLowerCase()}
  {@const preview = badge ? draftTemplate.emblem : landscape ? value || (!form.heroImages.some(Boolean) && draftTemplate.heroImages[Number(slot.split(':')[1])]) : draftTemplate.stageArt[stageKey] || draftTemplate.chibi}
  <div class="ad-template-asset" class:is-wide={landscape}>
    <div class="ad-template-thumb">
      {#if preview}
        {#key preview}<img src={preview} alt="" onerror={(event) => (event.currentTarget.hidden = true)}/>{/key}
      {:else}
        <span aria-hidden="true">＋</span>
      {/if}
    </div>
    <div class="ad-template-asset-body">
      <div class="ad-template-asset-title">
        <span>{label}</span>
        <span class="ad-template-asset-state" class:is-set={Boolean(value)}>
          {value ? library.includes(value) ? '图库' : '自定义' : badge && preview !== DEFAULT_EMBLEM ? '同好会头像' : preview ? '使用默认' : '未设置'}
        </span>
      </div>
      <small class="ad-template-asset-hint">{hint}</small>
      {#if !badge}
        <div class="asset-gallery" class:landscape role="group" aria-label={label+'图库'}>
          {#each library as src, index}
            <button type="button" aria-label={label+' · 图 '+(index+1)} aria-pressed={src===preview}
              onclick={() => onvalue(src)}>
              <img src={src} loading="lazy" alt=""/>
            </button>
          {/each}
        </div>
      {/if}
      <div class="ad-template-asset-actions">
        {#if value}
          <button type="button" class="ad-asset-remove" onclick={() => onvalue('')}>
            {badge && eventData.club_logo ? '使用同好会头像' : landscape ? '移除' : '恢复默认'}
          </button>
        {/if}
        <label class="ad-upload-pill" class:is-busy={uploading === slot}>
          {uploading === slot ? '上传中…' : badge ? (value ? '替换图片' : '上传图片') : '自定义'}
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            disabled={Boolean(uploading) || locked || busy}
            onchange={async (event) => {
              const input = event.currentTarget;
              await uploadTemplateAsset(input.files?.[0], slot);
              input.value = '';
            }}
          />
        </label>
      </div>
    </div>
  </div>
{/snippet}

<div class="ad-overview-grid">
  <div class="ad-stack">
    <section class="ad-card">
      <header class="ad-card-head">
        <div>
          <h2>活动信息</h2>
          <p>设置活动名称、参与范围、提名提醒时间和每轮提醒时长。</p>
        </div>
        <button type="button" class="ad-btn ad-btn-quiet" onclick={() => (schemeOpen = true)}>方案说明</button>
      </header>
      <fieldset disabled={locked || Boolean(saving) || busy}>
        <div class="ad-form-grid">
          <label class="ad-field ad-span-2">
            <span>活动名称</span>
            <input
              maxlength="80"
              value={form.name}
              placeholder={bracket?'例如：年度萌战':'例如：年度作品评选'}
              oninput={(event) => update({ name: event.currentTarget.value })}
            />
          </label>
          <label class="ad-field">
            <span>活动简介</span>
            <input maxlength="2000" placeholder="显示在活动中控的轮播图上" value={form.description} oninput={(event) => update({ description: event.currentTarget.value })}/>
          </label>
          <label class="ad-field">
            <span>参与范围</span>
            <select
              value={form.membersOnly ? 'members' : 'all'}
              onchange={(event) => update({ membersOnly: event.currentTarget.value === 'members' })}
            >
              <option value="all">所有登录用户</option>
              <option value="members">本会有效成员</option>
            </select>
          </label>
          <label class="ad-field">
            <span>提名提醒时间</span>
            <input
              type="datetime-local"
              value={toLocalInput(form.deadline)}
              onchange={(event) => update({ deadline: fromLocalInput(event.currentTarget.value) })}
            />
          </label>
          <label class="ad-field">
            <span>每人最多提名</span>
            <div class="ad-input-suffix">
              <input
                type="number"
                min="1"
                max="100"
                value={form.limit}
                oninput={(event) => update({ limit: Number(event.currentTarget.value) })}
              />
              <span>{unitLabel}</span>
            </div>
          </label>
          <label class="ad-field">
            <span>每轮提醒时长</span>
            <div class="ad-input-suffix">
              <input
                type="number"
                min="1"
                max="90"
                value={form.days}
                oninput={(event) => update({ days: Number(event.currentTarget.value) })}
              />
              <span>天</span>
            </div>
          </label>
          <p class="ad-field-note ad-span-2">时间仅用于提醒，不会自动截止或锁定阶段。每轮由管理员在中控手动截止并结算。</p>
        </div>
      </fieldset>
    </section>

    <section class="ad-card ad-template-card">
      <header class="ad-card-head">
        <div>
          <h2>活动模板与导出</h2>
          <p>控制当前活动的轮播壁纸、阶段装饰、徽章和提名海报。未配置时使用共享素材与默认 Chibi。</p>
        </div>
        <span class="ad-template-badge">{form.templatePreset === 'custom' ? '自定义' : '平台默认'}</span>
      </header>
      <div class="ad-template-preview" style={`--festival-ink:${draftTemplate.accentInk}`}>
        <div
          class="ad-template-preview-art"
          style={`background-image:linear-gradient(90deg,rgba(14,14,14,.9),rgba(14,14,14,.28)),url("${draftTemplate.heroImages[0]}")`}
        >
          {#if draftTemplate.exportEmblem}<img class="ad-template-preview-emblem" src={draftTemplate.exportEmblem} alt=""/>{/if}
          <div>
            <small>{eventData.club_name || '主办同好会'}</small>
            <strong>{draftTemplate.exportTitle}</strong>
            <span>{draftTemplate.exportSubtitle}</span>
          </div>
          {#if draftTemplate.chibi}<img class="ad-template-preview-chibi" src={draftTemplate.chibi} alt=""/>{/if}
        </div>
        <div class="ad-template-preview-copy">
          <span>海报标题与主题色</span>
          <strong style="color:var(--festival-ink)">{form.templatePreset === 'custom' ? '自定义样式' : 'VNFest 默认样式'}</strong>
          <p>
            {form.templatePreset === 'custom'
              ? '未填写的项目自动回落到共享默认素材与默认 Chibi。上传素材仅保存在本活动，不会影响其他同好会。'
              : '海报使用主办同好会头像和活动名称，头像缺失时显示共享 Chibi。'}
          </p>
          <small>海报页脚：{draftTemplate.exportFooter}</small>
        </div>
      </div>

      <fieldset
        class="ad-template-fieldset"
        disabled={locked || Boolean(saving) || busy || Boolean(uploading)}
      >
        <div class="ad-template-toolbar">
          <div>
            <strong>模板来源</strong>
            <p>恢复平台默认并保存会清除本次活动的自定义配置。</p>
          </div>
          <div class="ad-template-presets" role="group" aria-label="活动模板来源">
            <button
              type="button"
              class:is-active={form.templatePreset === 'neutral'}
              aria-pressed={form.templatePreset === 'neutral'}
              onclick={() => update({ templatePreset: 'neutral' })}
            >平台默认</button>
            <button
              type="button"
              class:is-active={form.templatePreset === 'custom'}
              aria-pressed={form.templatePreset === 'custom'}
              onclick={() => update({ templatePreset: 'custom' })}
            >自定义模板</button>
          </div>
        </div>

        {#if form.templatePreset === 'custom'}
          <div class="ad-form-grid ad-template-copy-grid">
            <label class="ad-field">
              <span>导出标题</span>
              <input
                maxlength="120"
                value={form.exportTitle}
                placeholder={eventData.title || '活动名称'}
                oninput={(event) => update({ exportTitle: event.currentTarget.value })}
              />
            </label>
            <label class="ad-field">
              <span>导出副标题</span>
              <input
                maxlength="120"
                value={form.exportSubtitle}
                placeholder={bracket?'VNFest · 同好会角色评选':'VNFest · 同好会作品评选'}
                oninput={(event) => update({ exportSubtitle: event.currentTarget.value })}
              />
            </label>
            <label class="ad-field">
              <span>导出页脚</span>
              <input
                maxlength="160"
                value={form.exportFooter}
                placeholder={`${form.name || eventData.title || '活动名称'} · 提名阶段`}
                oninput={(event) => update({ exportFooter: event.currentTarget.value })}
              />
            </label>
            <label class="ad-field">
              <span>主题强调色</span>
              <div class="ad-color-field">
                <input
                  type="color"
                  aria-label="选择主题强调色"
                  value={/^#[0-9a-fA-F]{6}$/.test(form.accent) ? form.accent : DEFAULT_ACCENT}
                  oninput={(event) => update({ accent: event.currentTarget.value })}
                />
                <input
                  maxlength="7"
                  class="ad-color-code"
                  value={form.accent}
                  placeholder={DEFAULT_ACCENT}
                  oninput={(event) => update({ accent: event.currentTarget.value })}
                />
                {#if form.accent}
                  <button type="button" class="ad-btn ad-btn-quiet ad-btn-small" onclick={() => update({ accent: '' })}>恢复默认</button>
                {/if}
              </div>
            </label>
          </div>

          <details class="ad-template-assets" open>
            <summary>轮播、徽章与阶段角色 <small>从图库选择，或点「自定义」上传</small></summary>
            <div class="ad-template-assets-grid">
              {@render templateAssetField('活动徽章', 'emblem', form.emblem, (value) => update({ emblem: value }), '默认使用主办同好会头像，可单独上传活动徽章')}
              {@render templateAssetField('默认阶段角色', 'chibi', form.chibi, (value) => update({ chibi: value }), '各阶段可单独更换角色')}
              {#each [0, 1, 2] as index}
                {@render templateAssetField(
                  `轮播壁纸 ${index + 1}`,
                  `hero:${index}`,
                  form.heroImages[index] || '',
                  (value) => setHeroImage(index, value),
                  index === 0 ? '选择后仅轮播已设置的壁纸' : '可选',
                )}
              {/each}
            </div>
          </details>

          <details class="ad-template-assets">
            <summary>分阶段角色覆盖 <small>可为提名、海选和正式投票分别设置</small></summary>
            <div class="ad-template-assets-grid">
              {@render templateAssetField('提名阶段装饰图', 'stageArtNomination', form.stageArtNomination, (value) => update({ stageArtNomination: value }), '留空沿用默认阶段角色')}
              {@render templateAssetField('海选阶段装饰图', 'stageArtQualify', form.stageArtQualify, (value) => update({ stageArtQualify: value }), '留空沿用默认阶段角色')}
              {@render templateAssetField('正式投票装饰图', 'stageArtVoting', form.stageArtVoting, (value) => update({ stageArtVoting: value }), '留空沿用默认阶段角色')}
            </div>
          </details>
        {:else}
          <p class="ad-template-neutral-note">
            平台默认模板使用同好会头像、共享壁纸和阶段角色。切换至自定义模板可从图库挑选。
          </p>
        {/if}
      </fieldset>
    </section>

    <section class="ad-card">
      <header class="ad-card-head">
        <div>
          <h2>海选规则</h2>
          <p>按当前名单顺序蛇形均衡分组，完成全部分组后统一提交。</p>
        </div>
      </header>
      <fieldset disabled={locked || Boolean(saving) || busy}>
        <div class="ad-form-grid ad-form-grid-four">
          <label class="ad-field">
            <span>分组数量</span>
            <select
              value={form.pools}
              onchange={(event) => {
                const nextPools = Number(event.currentTarget.value);
                update({ pools: nextPools, take: count / nextPools, ...(bracket?{maximum:Math.min(maximum,32/nextPools),minimum:Math.min(minimum,32/nextPools)}:{}) });
              }}
            >
              <option value={2}>两组</option>
              <option value={4}>四组</option>
            </select>
          </label>
          <label class="ad-field">
            <span>每组晋级</span>
            <div class="ad-input-suffix">
              <input
                type="number"
                min="1"
                max="128"
                readonly={form.module !== 'classic'}
                value={form.take}
                oninput={(event) => update({ take: Number(event.currentTarget.value) })}
              />
              <span>{unitLabel}</span>
            </div>
          </label>
          <label class="ad-field">
            <span>每人每组最少选</span>
            <div class="ad-input-suffix">
              <input
                type="number"
                min="1"
                max="128"
                value={form.minimum}
                oninput={(event) => update({ minimum: Number(event.currentTarget.value) })}
              />
              <span>{unitLabel}</span>
            </div>
          </label>
          <label class="ad-field">
            <span>每人每组最多选</span>
            <div class="ad-input-suffix">
              <input
                type="number"
                min="1"
                max="128"
                value={form.maximum}
                oninput={(event) => update({ maximum: Number(event.currentTarget.value) })}
              />
              <span>{unitLabel}</span>
            </div>
          </label>
          {#if form.module === 'classic'}
            <label class="ad-field">
              <span>分组与决选计票</span>
              <select
                value={form.scoring}
                onchange={(event) => update({ scoring: event.currentTarget.value })}
              >
                <option value="votes">按票数</option>
                <option value="score">按评分</option>
              </select>
            </label>
          {:else if form.module === 'tier'}
            <label class="ad-field">
              <span>总分相同时</span>
              <select aria-label="总分相同时" value={form.countback?'countback':'runoff'} onchange={e=>update({countback:e.currentTarget.value==='countback'})}>
                <option value="runoff">直接加赛</option>
                <option value="countback">依次比较 S、A 票数，仍同分再加赛</option>
              </select>
            </label>
          {/if}
        </div>
      </fieldset>
      <p class="ad-field-note">{form.module === 'classic' ? '每组晋级数可调整，晋级作品将均分为四组。' : '每组名额根据分组数量自动分配。'} 海选至少需要 {minCandidates} {unitLabel}有效候选。</p>
    </section>

    {#if bracket}
      <section class="ad-card"><h2>角色对决 · 1v1</h2><p>{modePreview}</p><p>{modeNote}决赛和季军赛分别确定前两名与第三、第四名。</p></section>
    {:else}
    <section class="ad-card">
      <header class="ad-card-head">
        <div>
          <h2>正式投票方式</h2>
          <p>选择适合本届活动的计分与晋级方式。</p>
        </div>
        <button type="button" class="ad-btn ad-btn-quiet" onclick={openModeGuide}>玩法详解</button>
      </header>
      <fieldset disabled={locked || Boolean(saving) || busy}>
        <div class="ad-mode-grid">
          {#each Object.entries(CONTEST_MODES) as [key, item]}
            <label class="ad-mode-option" class:is-selected={form.module === key}>
              <input
                type="radio"
                name="contest-module"
                value={key}
                checked={form.module === key}
                onchange={() => changeMode(key)}
              />
              <span class="ad-mode-copy">
                <span class="ad-mode-head"><strong>{item.name}</strong><em>{item.symbol}</em></span>
                <small>{item.description}</small>
              </span>
            </label>
          {/each}
        </div>
      </fieldset>
    </section>
    {/if}
  </div>

  <aside class="ad-summary-card">
    <header>
      <h2>赛程预演</h2>
      <span>{mode.symbol}</span>
    </header>
    <ol class="ad-schedule-preview">
      <li>
        <span>01</span>
        <div><strong>提名与整理</strong><p>至少需要 {minCandidates} {unitLabel}候选</p></div>
      </li>
      <li>
        <span>02</span>
        <div><strong>海选 · {pools || 0} 组</strong><p>每组晋级 {take || 0} {unitLabel} · 每人每组 {minimum}–{maximum} {unitLabel}</p></div>
      </li>
      <li>
        <span>03</span>
        <div>
          <strong>{form.module === 'direct' ? '直接票选 · 最终入选' : `正式投票 · ${mode.name}`}</strong>
          <p>{modePreview}</p>
        </div>
      </li>
    </ol>
    <p class="ad-summary-note">{modeNote}</p>
    {#if validation.error && !locked}
      <div class="ad-warning" role="alert">
        <span>{validation.error}</span>
        {#if validation.targetCount && count !== validation.targetCount}
          <button type="button" class="ad-btn ad-btn-small" onclick={() => update({ take: validation.targetCount / pools })}>
            改为每组 {validation.targetCount / pools} {unitLabel}
          </button>
        {/if}
      </div>
    {/if}
    {#if locked}
      <p class="ad-summary-note">进入海选后配置已锁定。可在阶段管理中继续推进活动。</p>
    {:else if editableActive}
      <div class="ad-summary-actions">
        <button
          type="button"
          class="ad-btn ad-btn-primary ad-btn-block"
          disabled={!dirty || Boolean(validation.error) || Boolean(saving) || busy || Boolean(uploading)}
          onclick={() => save('settings')}
        >{saving === 'settings' ? '正在保存…' : '保存并应用'}</button>
        <p class="ad-summary-note">
          {dirty
            ? '保存后立即生效；确认提名结果并进入海选后，配置将自动锁定。'
            : '当前配置已保存。进入海选前仍可继续调整。'}
        </p>
      </div>
    {:else}
      <div class="ad-summary-actions">
        {#if reviewedDraft && !dirty}
          <button
            type="button"
            class="ad-btn ad-btn-primary ad-btn-block"
            disabled={Boolean(validation.error) || Boolean(saving) || busy || Boolean(uploading)}
            onclick={onPublish}
          >发布并开放提名</button>
        {:else}
          <button
            type="button"
            class="ad-btn ad-btn-primary ad-btn-block"
            disabled={Boolean(validation.error) || Boolean(saving) || busy || Boolean(uploading)}
            onclick={() => save('review')}
          >{saving === 'review' ? '正在检查…' : (reviewedDraft ? '保存修改并重新检查' : '提交并检查配置')}</button>
        {/if}
        {#if !(reviewedDraft && !dirty)}
          <button
            type="button"
            class="ad-btn ad-btn-block"
            disabled={Boolean(validation.error) || Boolean(saving) || busy || Boolean(uploading)}
            onclick={() => save('settings')}
          >{saving === 'settings' ? '正在保存…' : '保存草稿'}</button>
        {/if}
        <p class="ad-summary-note">
          {reviewedDraft && !dirty
            ? '配置已通过检查。发布后即可开放提名，进入海选前仍可继续调整。'
            : '提交检查后即可在本活动中控发布；进入海选后配置锁定。'}
        </p>
      </div>
    {/if}
  </aside>
</div>

<AdminModal
  open={schemeOpen}
  title="使用方案 · 活动怎么运行"
  width="min(760px, calc(100vw - 28px))"
  onClose={() => (schemeOpen = false)}
>
  <div class="ad-guide">
    {#if bracket}
      <p class="ad-guide-lead">萌战只收录 Bangumi 与 VNDB 的角色条目。提名、海选与后续淘汰赛都在本活动中控内运行，每轮由管理员手动开启、截止和结算，时间只作提醒。</p>
      <div class="ad-guide-snapshot">
        <div><small>当前玩法</small><strong>角色 1v1 淘汰赛</strong></div>
        <div><small>海选分组</small><strong>{pools} 组 · 每组晋级 {take} 名</strong></div>
        <div><small>每组选择</small><strong>每人 {minimum}–{maximum} 名</strong></div>
        <div><small>淘汰赛规模</small><strong>32 名角色进入正赛</strong></div>
      </div>
      <ol class="ad-guide-timeline">
        <li><span>01</span><div><h4>配置并发布活动</h4><p>设置活动名称、参与范围、提名提醒时间、每人最多提名和每轮提醒时长，再确定海选分组与活动模板。提交检查后在本活动中控发布活动；发布后只要仍在提名阶段，配置仍可继续调整。</p></div></li>
        <li><span>02</span><div><h4>角色提名</h4><p>参与者登录后搜索 Bangumi 或 VNDB 收录的角色，选中结果会自动带入名称、头像、所属作品和来源。每人最多提名 {form.limit || 0} 名，管理员手动截止前可以修改自己的提名。</p></div></li>
        <li><span>03</span><div><h4>名单整理与海选</h4><p>管理员可合并重复角色、排除无效候选或通过角色搜索补充遗漏项。核对有效名单后，由管理员手动截止提名并确认开启海选：系统按名单顺序蛇形均衡分成 {pools} 组，参与者在每组选择 {minimum} 至 {maximum} 名角色；每组晋级 {take} 名。</p></div></li>
        <li><span>04</span><div><h4>1v1 淘汰赛与决赛阶段</h4><p>海选晋级 32 名角色后，依次进行 32 强、16 强、八强与半决赛，每场二选一。八强与半决赛阶段只进行对阵，不混入排位投票；半决赛胜者进入决赛，负者进入季军赛。管理员可在未开启的轮次调整对阵。</p></div></li>
        <li><span>05</span><div><h4>决赛与排位投票</h4><p>决赛阶段同时进行决赛、季军赛与两场排位投票。决赛与季军赛确定冠军、亚军、季军和第 4 名；八强落败的 4 名角色通过排位投票确定第 5–8 名，十六强落败的 8 名角色通过排位投票选出第 9–12 名。每轮由管理员手动截止并确认，出现平票时先生成加赛，必要时由管理员裁定。</p></div></li>
      </ol>
      <div class="ad-guide-principles">
        <div><span>名单门槛</span><p>开启海选前，有效角色总数至少需要 32 名，且每组候选不少于每人最多可选数量。萌战仅接受角色条目，不能补入作品条目。</p></div>
        <div><span>推进方式</span><p>阶段开启、名单整理、手动截止、对阵调整与晋级确认都在本活动中控完成。进入海选后配置锁定，之后的每轮对阵由阶段管理维护。</p></div>
      </div>
    {:else}
    <p class="ad-guide-lead">{form.module === 'direct' ? '海选完成后，确认各组入选名单即可公布结果。' : '海选确认后，还需开启正式投票并结算。'} 每轮由管理员随时手动截止并结算，时间只作提醒。进入海选后，赛制和模板锁定。</p>
    <div class="ad-guide-snapshot">
      <div><small>当前玩法</small><strong>{mode.name}</strong></div>
      <div><small>海选分组</small><strong>{pools} 组 · 每组晋级 {take} 部</strong></div>
      <div><small>每组选择</small><strong>每人 {minimum}–{maximum} 部</strong></div>
      <div><small>正式阶段</small><strong>{form.module === 'direct' ? '由海选直接产生 12 部' : `${count} 部进入后续阶段`}</strong></div>
    </div>
    <ol class="ad-guide-timeline">
      <li><span>01</span><div><h4>配置并发布活动</h4><p>设置活动名称、参与范围、提名提醒时间、每人最多提名和每轮提醒时长，再确定海选分组、正式投票方式与活动模板。提交检查后在本活动中控发布活动；发布后只要仍在提名阶段，配置仍可继续调整。</p></div></li>
      <li><span>02</span><div><h4>作品提名</h4><p>参与者登录后搜索 Bangumi 或 VNDB 收录的作品，选中结果会自动带入标题、封面和来源编号。每人最多提名 {form.limit || 0} 部，管理员手动截止前可以修改自己的提名。</p></div></li>
      <li><span>03</span><div><h4>名单整理与海选</h4><p>管理员可合并重复条目、排除无效候选或补充作品。核对有效名单后，由管理员手动截止提名并确认开启海选：系统按名单顺序蛇形均衡分成 {pools} 组，参与者在每组选择 {minimum} 至 {maximum} 部作品；每组晋级 {take} 部。</p></div></li>
      <li>
        <span>04</span>
        <div>
          <h4>{form.module === 'direct' ? '海选直接产生最终名单' : form.module === 'tier' ? '正式投票 · 偏好排序' : '正式投票 · 分组晋级与决选'}</h4>
          <p>{form.module === 'direct'
            ? '海选由管理员手动截止并确认结果。系统按各组得票顺序直接产生最终十二部作品；此玩法不会再开启单独的正式投票阶段。'
            : form.module === 'tier'
              ? '海选确认后，48 部作品会均衡分为四组。参与者在每组内逐部偏好排序，完成 S、A、B、C 四档排序；系统按 4、3、2、1 分汇总所有参与者的选择，选出最终前十二。'
              : '海选确认后，晋级作品均衡分入 A–D 四组。各组先选出前三名，共十二部进入统一决选，再按票数或评分确定最终排名。'}</p>
        </div>
      </li>
      <li><span>05</span><div><h4>公布结果</h4><p>每轮由管理员核对后手动截止并确认推进，时间仅作提醒，不会自动结算。出现平票时系统先生成加赛；必要时由管理员确认裁定。最终名单与活动调整记录会在活动页公开展示。</p></div></li>
    </ol>
    <div class="ad-guide-principles">
      <div><span>名单门槛</span><p>开启海选前，有效候选总数需覆盖正式阶段需求，且每组候选不少于每人最多可选数量。当前配置预计至少需要 {minCandidates} 部有效候选。</p></div>
      <div><span>推进方式</span><p>阶段开启、名单整理、手动截止与晋级确认都在本活动中控的对应页面完成。只要尚未从提名推进到海选，活动配置都可以继续保存；进入海选后配置锁定。</p></div>
    </div>
    {/if}
  </div>
  {#snippet footer()}
    <span class="ad-modal-hint">规则修改在保存后生效</span>
    <button type="button" class="ad-btn ad-btn-primary" onclick={() => (schemeOpen = false)}>我知道了</button>
  {/snippet}
</AdminModal>

<AdminModal
  open={modeGuideOpen}
  title="正式投票方式 · 三种玩法分别怎么进行"
  width="min(860px, calc(100vw - 28px))"
  onClose={() => (modeGuideOpen = false)}
>
  <div class="ad-mode-guide-layout">
    <div class="ad-mode-guide-tabs" role="tablist" aria-label="正式投票方式">
      {#each Object.entries(CONTEST_MODES) as [key, item], index}
        <button
          type="button"
          role="tab"
          aria-selected={guideMode === key}
          class:is-active={guideMode === key}
          onclick={() => (guideMode = key)}
        >
          <span>{String(index + 1).padStart(2, '0')}</span>
          <span>
            <strong>{item.name}</strong>
            <small>{item.symbol} · {CONTEST_MODE_GUIDES[key].eyebrow}</small>
          </span>
          {#if form.module === key}<em>当前采用</em>{/if}
        </button>
      {/each}
    </div>
    <section class="ad-mode-guide-detail" role="tabpanel" aria-label={mode.name}>
      <header>
        <span>{guide.eyebrow}</span>
        <h3>{CONTEST_MODES[guideMode].name}</h3>
        <p>{guide.summary}</p>
      </header>
      <div class="ad-mode-guide-current">
        <strong>{form.module === guideMode ? '当前配置' : '采用后配置'}</strong>
        <p>
          海选 {guidePools} 组，每组晋级 {guideTake} 部；每人每组选择 {minimum}–{maximum} 部。
          {guideMode === 'tier'
            ? '采用后，海选共晋级 48 部，再分为四组进行偏好排序；每组每档 3 部。'
            : guideMode === 'classic'
              ? `采用后，海选共晋级 ${guideCount} 部，再均衡分为 A–D 四组；每组选出 3 部进入十二强决选。`
              : `采用后，海选共产生 12 部入选作品；分为 ${guidePools} 组时每组入选 ${guideTake} 部。`}
        </p>
      </div>
      <ol class="ad-mode-flow" aria-label={`${CONTEST_MODES[guideMode].name}流程`}>
        {#each guide.flow as step}<li>{step}</li>{/each}
      </ol>
      <div class="ad-mode-points">
        {#each guide.points as point}
          <div><strong>{point.title}</strong><p>{point.body}</p></div>
        {/each}
      </div>
      <div class="ad-mode-fit"><span>适用场景</span><p>{guide.bestFor}</p></div>
      <p class="ad-field-note">{guide.footnote}</p>
    </section>
  </div>
  {#snippet footer()}
    <button type="button" class="ad-btn" onclick={() => { modeGuideOpen = false; schemeOpen = true; }}>查看完整使用方案</button>
    {#if switchingMode}
      <button type="button" class="ad-btn" onclick={() => (modeGuideOpen = false)}>暂不切换</button>
      <button type="button" class="ad-btn ad-btn-primary" onclick={applyGuideMode}>采用「{CONTEST_MODES[guideMode].name}」</button>
    {:else}
      <button type="button" class="ad-btn ad-btn-primary" onclick={() => (modeGuideOpen = false)}>知道了</button>
    {/if}
  {/snippet}
</AdminModal>
