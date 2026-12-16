export const CONTEST_MODES = {
  tier: {
    name: '偏好排序',
    description: '逐部比较，按四档积分选出全场前十二。',
    symbol: 'S / A',
  },
  classic: {
    name: '分组晋级决选',
    description: '四组各取三部，再进行十二强决选。',
    symbol: '4 → 1',
  },
  direct: {
    name: '直接票选',
    description: '海选各组按得票数直接产生十二部入选作品。',
    symbol: '+1',
  },
};

export const CONTEST_MODE_GUIDES = {
  tier: {
    eyebrow: '逐部比较 · 四档积分',
    summary: '先把海选晋级的 48 部作品均衡分入四组，再通过偏好排序完成每位参与者的个人分档，最后汇总四档积分选出前十二。',
    flow: ['海选晋级 48 部', '均衡分为四组', '每组 12 部逐部比较', '完成 S / A / B / C 分档', '汇总积分取前十二'],
    points: [
      {
        title: '分组方式',
        body: '系统按当前名单顺序蛇形分配，将 48 部作品均衡分入 A–D 四组，每组 12 部作品。',
      },
      {
        title: '参与方式',
        body: '每位参与者依次完成四组比较。每组通过多次二选一排出偏好顺序，再按顺序每三部划为一档。',
      },
      {
        title: '计分与晋级',
        body: '每组前三名为 S 档，其后依次为 A、B、C 档，每档各 3 部。S、A、B、C 分别计 4、3、2、1 分；汇总所有参与者的评分后，按总分选出前十二。默认同分加赛，逐部评 1–10 分。也可在提名结束前选择先比较 S 票数、再比较 A 票数，仍同分再加赛。仅处理影响前十二名次的同分。',
      },
    ],
    bestFor: '希望参与者完整比较作品差异，并用清晰的偏好梯度决定最终名单。',
    footnote: '本玩法固定使用 48 部晋级作品，正式阶段不再单独设置分组淘汰。',
  },
  classic: {
    eyebrow: '分组对抗 · 十二强决选',
    summary: '海选晋级的作品先均分为 A–D 四组，每组选出前三名，共十二部进入统一决选，再产生最终排名。',
    flow: ['海选晋级', '均衡分为 A–D 四组', '每组前三名晋级', '十二强统一决选', '产生最终排名'],
    points: [
      {
        title: '分组方式',
        body: '正式阶段作品总数可在 16 至 128 部之间设置，但必须能被 4 整除。系统会按蛇形顺序均衡分入四组，默认 48 部即每组 12 部。',
      },
      {
        title: '分组阶段',
        body: '按票数计票时，每位参与者每组最多选择 3 部；按评分计票时，需要为本组全部作品评分。各组前 3 名晋级。',
      },
      {
        title: '最终决选',
        body: '四组共 12 部作品进入统一决选，重新计票，分组成绩不带入。票选可选 1–3 部，评分需为全部作品打 1–10 分。影响晋级或最终名次的平票进入加赛，票选加赛每场限选 1 部。',
      },
    ],
    bestFor: '希望保留分组对抗阶段，再把各组强手放到同一轮集中决选。',
    footnote: '阶段顺序固定为：海选 → 分组投票 → 十二强统一决选。',
  },
  direct: {
    eyebrow: '一轮投票 · 直接入选',
    summary: '海选各组按得票顺序直接决定入选作品，确认结果后活动结束，不再开启额外的正式投票阶段。',
    flow: ['提名并整理候选', '海选分入两组或四组', '各组独立投票', '按组内票数直接产生十二器'],
    points: [
      {
        title: '席位分配',
        body: '最终入选固定为 12 部。分为两组时每组选出 6 部，分为四组时每组选出 3 部。',
      },
      {
        title: '参与方式',
        body: '参与者在海选每组中按规定的最少至最多数量选择作品，后台按组汇总得票。',
      },
      {
        title: '流程终点',
        body: '海选由管理员手动截止并确认后，直接产生最终名单，不再进入正式投票页。最终名单按分组与组内得票顺序展示。',
      },
    ],
    bestFor: '节奏更快、以产生入围名单为主，或希望所有投票都在海选一轮内完成。',
    footnote: '选择此玩法后，参与页不会显示单独的“正式投票”阶段。',
  },
};

export const STAGE_KIND_LABELS = {
  nomination: '提名',
  qualify: '海选',
  groups: '分组投票',
  final: '正式决选',
  runoff: '平票加赛',
};

export const OPERATION_LABELS = {
  create: '创建活动',
  settings: '保存活动设置',
  review: '提交配置检查',
  publish: '发布活动',
  entries: '调整候选名单',
  confirm: '确认阶段结果',
  open: '开启当前阶段',
  unstart: '退回分组',
  reorder: '调整分组或对阵',
  pause: '暂停活动',
  resume: '恢复活动',
  deadline: '调整提醒时间',
  codes_generate: '生成参与码',
  codes_revoke: '撤销参与码',
};

export const SOURCE_LABELS = {
  bangumi_subject: 'Bangumi',
  bangumi_character: 'Bangumi',
  vndb_vn: 'VNDB',
  vndb_character: 'VNDB',
};

export function contestModeLabel(event) {
  if(event.type==='moe')return '角色 1v1 淘汰赛';
  return CONTEST_MODES[event?.rules?.module]?.name || '传统赛制';
}

export function contestRulesLocked(event) {
  if (!event || event.status === 'draft') return false;
  if (event.status !== 'active' && event.status !== 'paused') return true;
  const current = (event.stages || []).find((stage) => stage.id === event.current);
  return !(current && current.kind === 'nomination' && current.status !== 'settled');
}

export function canManageContest(auth, event) {
  if (!auth?.user_id || !event) return false;
  if (auth.role === 'super_admin') return true;
  return (auth.memberships || []).some((membership) => (
    Number(membership.club_id) === Number(event.club_id)
    && membership.country === event.country
    && membership.status === 'active'
    && ['representative', 'manager'].includes(membership.role)
  ));
}

export function contestStatus(event) {
  if (!event) return { key: 'loading', label: '加载中' };
  if (event.status === 'draft') {
    return event.rules?.reviewed
      ? { key: 'reviewed', label: '待启动' }
      : { key: 'draft', label: '配置中' };
  }
  return {
    active: { key: 'active', label: '进行中' },
    paused: { key: 'paused', label: '已暂停' },
    completed: { key: 'completed', label: '已结束' },
  }[event.status] || { key: 'published', label: '已发布' };
}

export function contestFormFromEvent(event) {
  const rules = event?.rules || {};
  const template = event?.template && typeof event.template === 'object' ? event.template : {};
  const stageArt = template.stage_art && typeof template.stage_art === 'object' ? template.stage_art : {};
  const pools = Number(rules.pools) || 2;
  const count = Number(rules.count) || 48;
  return {
    name: event?.title || '',
    description: event?.description || '',
    membersOnly: Boolean(rules.members_only),
    deadline: Number(event?.nomination_deadline) || 0,
    limit: Number(rules.nomination_limit) || 12,
    module: rules.module==='bracket'?'bracket':CONTEST_MODES[rules.module] ? rules.module : 'tier',
    pools,
    take: count / pools,
    minimum: Number(rules.minimum) || 9,
    maximum: Number(rules.max_select) || 12,
    countback: Boolean(rules.tier_countback),
    scoring: rules.module === 'classic' && rules.mode === 'votes' ? 'votes' : 'score',
    days: event?.round_seconds ? Number(event.round_seconds) / 86400 : 3,
    templatePreset: template.preset === 'custom' ? 'custom' : 'neutral',
    exportTitle: template.export_title || '',
    exportSubtitle: template.export_subtitle || '',
    exportFooter: template.export_footer || '',
    emblem: template.emblem || '',
    chibi: template.chibi || '',
    heroImages: [...(Array.isArray(template.hero_images) ? template.hero_images : []), '', '', ''].slice(0, 3),
    stageArtNomination: stageArt.nomination || '',
    stageArtQualify: stageArt.qualify || '',
    stageArtVoting: stageArt.voting || stageArt.final || '',
    accent: template.accent || '',
  };
}

const SHARED_TEMPLATE_ASSET = /^\/contest-assets\/templates\/shared\/[a-zA-Z0-9._/-]+$/;
const UPLOAD_TEMPLATE_ASSET = /^\/uploads\/contests\/([a-zA-Z0-9_-]+)\/[a-zA-Z0-9._/-]+$/;

function validTemplateAsset(value, eventId = '') {
  const asset = String(value || '').trim();
  if (!asset) return true;
  if (asset.length > 600 || asset.includes('..') || asset.includes('//')) return false;
  if (SHARED_TEMPLATE_ASSET.test(asset)) return true;
  const upload = UPLOAD_TEMPLATE_ASSET.exec(asset);
  return Boolean(upload && eventId && upload[1] === String(eventId));
}

export function validateContestForm(form, eventId = '') {
  const pools = Number(form.pools) || 0;
  const take = Number(form.take) || 0;
  const count = pools * take;
  const minimum = Number(form.minimum) || 0;
  const maximum = Number(form.maximum) || 0;
  const days = Number(form.days) || 0;
  const limit = Number(form.limit) || 0;
  const targetCount = form.module==='bracket'?32:form.module === 'tier' ? 48 : form.module === 'direct' ? 12 : 0;
  const unit = form.module === 'bracket' ? '名' : '部';
  let error = '';

  if (!String(form.name || '').trim()) {
    error = '请填写活动名称。';
  } else if (!form.deadline) {
    error = '请选择提名提醒时间。';
  } else if (limit < 1 || limit > 100) {
    error = `每人最多提名应在 1 至 100 ${unit}之间。`;
  } else if (days < 1 || days > 90) {
    error = '每轮提醒时长应在 1 至 90 天之间。';
  } else if (![2, 4].includes(pools)) {
    error = '海选分组应为两组或四组。';
  } else if (!Number.isInteger(take) || take < 1 || take > 128) {
    error = '每组晋级数量应为正整数。';
  } else if (count < 12 || count > 128) {
    error = `正式阶段候选总数应在 12 至 128 ${unit}之间。`;
  } else if (targetCount && count !== targetCount) {
    error = `此玩法需要 ${targetCount} ${unit}，当前为 ${count} ${unit}。`;
  } else if (form.module === 'classic' && (count % 4 || count < 16)) {
    error = '晋级作品须能均分四组，每组至少四部。';
  } else if (form.module==='bracket' && maximum>take) {
    error = '每组最多选择人数不能超过晋级人数。';
  } else if (minimum < 1 || minimum > maximum || maximum > 128) {
    error = '请检查每人的选择数量上下限。';
  }

  if (!error) {
    if (!['neutral', 'custom'].includes(form.templatePreset)) {
      error = '请选择有效的活动模板。';
    } else if (form.templatePreset === 'custom') {
      const titleLength = Array.from(String(form.exportTitle || '').trim()).length;
      const subtitleLength = Array.from(String(form.exportSubtitle || '').trim()).length;
      const footerLength = Array.from(String(form.exportFooter || '').trim()).length;
      const assets = [
        ...(form.heroImages || []),
        form.emblem,
        form.chibi,
        form.stageArtNomination,
        form.stageArtQualify,
        form.stageArtVoting,
      ];
      if (titleLength > 120 || subtitleLength > 120 || footerLength > 160) {
        error = '导出海报文字超出长度限制。';
      } else if (form.accent && !/^#[0-9a-fA-F]{6}$/.test(String(form.accent).trim())) {
        error = '主题色应使用 #RRGGBB 格式。';
      } else if (assets.some((asset) => !validTemplateAsset(asset, eventId))) {
        error = '模板图片地址无效，请重新上传。';
      }
    }
  }

  return { error, targetCount, count, pools, take };
}

export function contestRulesFromForm(form) {
  const { count } = validateContestForm(form);
  return {
    module: form.module,
    tier_countback: form.module === 'tier' && Boolean(form.countback),
    pools: Number(form.pools),
    count,
    minimum: Number(form.minimum),
    max_select: Number(form.maximum),
    nomination_limit: Number(form.limit),
    identity: 'account',
    members_only: Boolean(form.membersOnly),
    mode: form.module==='bracket'?'votes':form.module === 'tier' ? 'score' : form.module === 'direct' ? 'votes' : form.scoring,
    visibility: 'round_end',
  };
}

export function contestTemplateFromForm(form) {
  if (form.templatePreset !== 'custom') return { preset: 'neutral' };
  const template = { preset: 'custom' };
  const title = String(form.exportTitle || '').trim();
  const subtitle = String(form.exportSubtitle || '').trim();
  const footer = String(form.exportFooter || '').trim();
  const accent = String(form.accent || '').trim().toLowerCase();
  const emblem = String(form.emblem || '').trim();
  const chibi = String(form.chibi || '').trim();
  const heroImages = (form.heroImages || []).map((value) => String(value || '').trim()).filter(Boolean).slice(0, 3);
  const stageArt = {};
  const stageEntries = [
    ['nomination', form.stageArtNomination],
    ['qualify', form.stageArtQualify],
    ['voting', form.stageArtVoting],
  ];
  for (const [key, value] of stageEntries) {
    const asset = String(value || '').trim();
    if (asset) stageArt[key] = asset;
  }
  if (title) template.export_title = title;
  if (subtitle) template.export_subtitle = subtitle;
  if (footer) template.export_footer = footer;
  if (accent) template.accent = accent;
  if (emblem) template.emblem = emblem;
  if (chibi) template.chibi = chibi;
  if (heroImages.length) template.hero_images = heroImages;
  if (Object.keys(stageArt).length) template.stage_art = stageArt;
  return template;
}

export function toLocalInput(value) {
  if (!value) return '';
  const date = new Date(Number(value) * 1000);
  if (Number.isNaN(date.getTime())) return '';
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export function fromLocalInput(value) {
  if (!value) return 0;
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? 0 : Math.floor(time / 1000);
}

export function getCurrentStage(event) {
  if (!event) return null;
  return (event.stages || []).find((stage) => stage.id === event.current) || null;
}

export function getStageStatus(event, stage, nowSeconds) {
  if (!stage) return { key: 'pending', label: '尚未生成' };
  if (event?.status === 'paused' && stage.id === event.current) {
    return { key: 'paused', label: '活动已暂停' };
  }
  if (stage.status === 'settled') return { key: 'settled', label: '已结算' };
  if (stage.status === 'tie') return { key: 'tie', label: '待处理平票' };
  if (stage.status === 'ready') return { key: 'ready', label: '待开启' };
  if (stage.status === 'open') {
    return { key: 'open', label: '进行中' };
  }
  return { key: stage.status || 'pending', label: '准备中' };
}

export function activeEntries(event) {
  return (event?.entries || []).filter((entry) => entry.status === 'active');
}

export function entryMap(event) {
  return new Map((event?.entries || []).map((entry) => [entry.id, entry]));
}

export function sourceLabel(provider) {
  return SOURCE_LABELS[provider] || '站内条目';
}

export function normalizeEntryTitle(value) {
  return String(value || '').trim().toLocaleLowerCase().replace(/\s+/g, ' ');
}

export function formatDateTime(value, withSeconds = false) {
  if (!value) return '未设置';
  const date = new Date(typeof value === 'number' ? value * 1000 : value);
  if (Number.isNaN(date.getTime())) return '未设置';
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: withSeconds ? '2-digit' : undefined,
    hour12: false,
  }).format(date).replaceAll('/', '-');
}

export function formatRemaining(deadline, nowSeconds) {
  if (!deadline) return '未设置';
  const remaining = Math.max(0, Math.floor(deadline - nowSeconds));
  if (remaining <= 0) return '提醒时间已到';
  const days = Math.floor(remaining / 86400);
  const hours = Math.floor((remaining % 86400) / 3600);
  const minutes = Math.floor((remaining % 3600) / 60);
  const seconds = remaining % 60;
  if (days > 0) return `${days} 天 ${hours} 小时`;
  if (hours > 0) return `${hours} 小时 ${minutes} 分`;
  if (minutes > 0) return `${minutes} 分 ${seconds} 秒`;
  return `${seconds} 秒`;
}

export function buildLifecycle(event) {
  if (!event) return [];
  const module = event.rules?.module || 'tier';
  if(module==='bracket'){
    const steps=['配置与发布','角色提名','海选','32 强','16 强','八强','半决赛','决赛','结果公布'];
    let current=getCurrentStage(event);
    if(current?.kind==='runoff')current=event.stages.find(item=>item.id===current.parent);
    const position=event.status==='completed'?8:!current?0:current.kind==='nomination'?1:current.kind==='qualify'?2:2+current.round;
    return steps.map((label,index)=>({id:String(index),label,state:index<position?'done':index===position?'current':'pending',hint:index<position?'已完成':index===position?'当前阶段':'待开启'}));
  }
  if (event.status === 'draft') {
    const future = ['作品提名', '海选'];
    if (module === 'tier') future.push('偏好排序');
    else if (module === 'classic') future.push('分组投票', '十二强决选');
    future.push('结果公布');
    return [
      { id: 'prepare', label: '配置与发布', state: 'current', hint: '当前步骤' },
      ...future.map((label, index) => ({
        id: `draft-${index}`,
        label,
        state: 'pending',
        hint: '等待发布',
      })),
    ];
  }
  const steps = [{ id: 'prepare', label: '配置与发布', state: 'done', hint: '已发布' }];
  for (const stage of event.stages || []) {
    let state = 'pending';
    if (stage.status === 'settled') state = 'done';
    else if (stage.id === event.current && event.status !== 'completed') state = 'current';
    else if (stage.status === 'open' || stage.status === 'tie') state = 'current';
    steps.push({
      id: stage.id,
      label: stage.kind === 'final' && module === 'tier' ? '偏好排序' : STAGE_KIND_LABELS[stage.kind] || stage.name,
      state,
      hint: stage.status === 'settled'
        ? '已完成'
        : stage.id === event.current
          ? (event.status === 'paused' ? '已暂停' : '当前阶段')
          : '等待开启',
    });
  }
  if(event.status!=='completed' && event.rules?.module){
    const remaining=[['qualify','海选']];
    if(module==='classic')remaining.push(['groups','分组投票'],['final','十二强决选']);
    if(module==='tier')remaining.push(['final','偏好排序']);
    for(const [kind,label] of remaining){
      if(!event.stages?.some(s=>s.kind===kind))steps.push({id:'next-'+kind,label,state:'pending',hint:'等待开启'});
    }
  }
  steps.push({
    id: 'results',
    label: '结果公布',
    state: event.status === 'completed' ? 'done' : 'pending',
    hint: event.status === 'completed' ? '已结束' : '等待完成',
  });
  return steps;
}

export function stageProgress(stage) {
  if (!stage) return { filled: 0, total: 0, text: '尚无当前阶段' };
  const units = stage.units || [];
  if (stage.kind === 'nomination') {
    return { filled: 0, total: 0, text: '等待管理员手动截止提名并确认名单' };
  }
  const total = units.length;
  const filled = units.filter((unit) => (unit.results || []).length > 0).length;
  return {
    filled,
    total,
    text: total ? `${filled} / ${total} 个投票单元已完成` : '尚无可展示的投票单元',
  };
}
