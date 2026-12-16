const CONTEST_API_ROOT = '/api/contests/v1/';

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
        body: '每组前三名为 S 档，其后依次为 A、B、C 档，每档各 3 部。S、A、B、C 分别计 4、3、2、1 分；汇总所有参与者的评分后，按总分选出前十二。',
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
        body: '四组共 12 部作品进入统一决选，按已选择的票数或评分方式确定最终排名。',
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

export const DEFAULT_CONTEST_RULES = {
  module: 'tier',
  identity: 'account',
  mode: 'score',
  count: 48,
  pools: 2,
  minimum: 9,
  max_select: 12,
  nomination_limit: 12,
  visibility: 'round_end',
};

export class ContestStudioError extends Error {
  constructor(message, payload = null, status = 0) {
    super(message);
    this.name = 'ContestStudioError';
    this.payload = payload;
    this.status = status;
  }
}

export function contestErrorMessage(error, fallback = '活动操作失败') {
  return error?.message || fallback;
}

export function createContestApi(clubId, country) {
  let csrf = '';

  async function request(path, { method = 'GET', body } = {}) {
    const response = await fetch(`${CONTEST_API_ROOT}${path}`, {
      method,
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Contest-CSRF': csrf,
      },
      body: method === 'GET' ? undefined : JSON.stringify(body || {}),
    });
    let payload;
    try {
      payload = await response.json();
    } catch {
      throw new ContestStudioError(`活动服务返回了无法解析的数据（HTTP ${response.status}）`, null, response.status);
    }
    if (!response.ok || payload?.success === false) {
      throw new ContestStudioError(payload?.message || `活动请求失败（HTTP ${response.status}）`, payload, response.status);
    }
    return payload.data;
  }

  async function bootstrap() {
    const data = await request('bootstrap');
    csrf = data?.csrf || '';
    return data;
  }

  async function post(path, body = {}) {
    if (!csrf) await bootstrap();
    return request(path, {
      method: 'POST',
      body: { ...body, club_id: clubId, country },
    });
  }

  return {
    bootstrap,
    get: (path) => request(path),
    post,
  };
}

export function contestStatus(event) {
  if (!event) return { label: '加载中', color: 'default' };
  if (event.status === 'draft') {
    return event.rules?.reviewed
      ? { label: '待启动', color: 'gold' }
      : { label: '配置中', color: 'default' };
  }
  return {
    active: { label: '进行中', color: 'green' },
    paused: { label: '已暂停', color: 'orange' },
    completed: { label: '已结束', color: 'default' },
  }[event.status] || { label: '已发布', color: 'default' };
}

export function contestModeLabel(event) {
  if(event.type==='moe')return '角色 1v1 淘汰赛';
  return CONTEST_MODES[event?.rules?.module]?.name || '传统赛制';
}

export function contestRulesLocked(event) {
  return Boolean(event && event.status !== 'draft');
}

export function contestWorkbenchUrl(event) {
  return `/contests/${encodeURIComponent(event.slug || event.id)}/?view=admin`;
}

export function contestFormFromEvent(event) {
  const rules = event.rules || {};
  const pools = Number(rules.pools) || 2;
  const count = Number(rules.count) || 48;
  return {
    name: event.title || '',
    membersOnly: Boolean(rules.members_only),
    deadline: Number(event.nomination_deadline) || 0,
    limit: Number(rules.nomination_limit) || 12,
    module: CONTEST_MODES[rules.module] ? rules.module : 'tier',
    pools,
    take: count / pools,
    minimum: Number(rules.minimum) || 9,
    maximum: Number(rules.max_select) || 12,
    scoring: rules.module === 'classic' && rules.mode === 'votes' ? 'votes' : 'score',
    days: event.round_seconds ? Number(event.round_seconds) / 86400 : 3,
  };
}

export function validateContestForm(form) {
  const pools = Number(form.pools) || 0;
  const take = Number(form.take) || 0;
  const count = pools * take;
  const minimum = Number(form.minimum) || 0;
  const maximum = Number(form.maximum) || 0;
  const days = Number(form.days) || 0;
  const limit = Number(form.limit) || 0;
  const targetCount = form.module === 'tier' ? 48 : form.module === 'direct' ? 12 : 0;
  let error = '';

  if (!String(form.name || '').trim()) {
    error = '请填写活动名称。';
  } else if (!form.deadline) {
    error = '请选择提名提醒时间。';
  } else if (limit < 1 || limit > 100) {
    error = '每人最多提名应在 1 至 100 部之间。';
  } else if (days < 1 || days > 90) {
    error = '每轮提醒时长应在 1 至 90 天之间。';
  } else if (![2, 4].includes(pools)) {
    error = '海选分组应为两组或四组。';
  } else if (!Number.isInteger(take) || take < 1 || take > 128) {
    error = '每组晋级数量应为正整数。';
  } else if (count < 12 || count > 128) {
    error = '正式阶段作品总数应在 12 至 128 部之间。';
  } else if (targetCount && count !== targetCount) {
    error = `此玩法需要 ${targetCount} 部，当前为 ${count} 部。`;
  } else if (form.module === 'classic' && (count % 4 || count < 16)) {
    error = '晋级作品须能均分四组，每组至少四部。';
  } else if (minimum < 1 || minimum > maximum || maximum > 128) {
    error = '请检查每人的选择数量上下限。';
  }

  return { error, targetCount, count, pools, take };
}

export function contestRulesFromForm(form) {
  const { count } = validateContestForm(form);
  return {
    module: form.module,
    pools: Number(form.pools),
    count,
    minimum: Number(form.minimum),
    max_select: Number(form.maximum),
    nomination_limit: Number(form.limit),
    identity: 'account',
    members_only: Boolean(form.membersOnly),
    mode: form.module === 'tier' ? 'score' : form.module === 'direct' ? 'votes' : form.scoring,
    visibility: 'round_end',
  };
}
