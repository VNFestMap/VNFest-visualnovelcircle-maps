export const phases = [
  {id:'overview',label:'概览'}, {id:'nomination',label:'提名'},
  {id:'qualify',label:'海选'}, {id:'voting',label:'正式投票'}, {id:'results',label:'结果'},
];
export const statusText = value => ({draft:'草稿',active:'进行中',paused:'已暂停',completed:'已结束',open:'开放中',ready:'待开启',closed:'已结束',tie:'待处理平票',settled:'已结束'}[value] || '等待更新');
export const regionName = value => ({china:'中国',japan:'日本'}[value] || '其他地区');
export const sourceName = value => value?.startsWith('bangumi') ? 'Bangumi' : 'VNDB';
export const sourceStatus = value => ({ok:'可用',empty:'无结果',rate_limited:'请求较多',timeout:'请求超时',parse_error:'响应格式异常',upstream_error:'暂时不可用'}[value] || '暂时不可用');
export function phaseFor(stage, stages = [], seen = new Set()) {
  if (!stage || seen.has(stage.id)) return 'voting';
  if (stage.kind === 'nomination' || stage.kind === 'qualify') return stage.kind;
  if (stage.kind === 'runoff') {
    seen.add(stage.id);
    return phaseFor(stages.find(s => s.id === stage.parent), stages, seen);
  }
  return 'voting';
}
export function contestFlow(event) {
  if (!event) return '';
  if (event.type === 'moe') return '一对一淘汰与排位投票，产生前十二名';
  switch (event.rules?.module) {
    case 'tier': return '偏好排序，按 S、A、B、C 四档积分选出前十二';
    case 'classic': return '四组各取前三名，再进行十二强统一决选';
    case 'direct': return '海选各组按得票直接产生最终十二部入选作品';
    default: return event.rules?.mode === 'score' ? '评分汇总产生最终排名' : '按票数产生最终排名';
  }
}
export function stageName(stage, stages = []) {
  if (!stage) return '等待开启';
  if(stage.rules?.module==='bracket'&&['moe','medals'].includes(stage.kind))return stage.name;
  if(stage.kind==='final' && stage.rules?.module==='tier')return '偏好排序';
  if (stage.kind === 'runoff') {
    const phase = phaseFor(stage, stages);
    return phase === 'qualify' ? '海选加赛' : '平票加赛';
  }
  return ({nomination:'提名',qualify:'海选',groups:stage.rules?.mode==='score'?'分组评分':'分组投票',final:'十二强决选',medals:'决赛与季军赛'}[stage.kind])
    || (stage.kind === 'moe' ? `第 ${stage.round || 1} 轮淘汰赛` : '正式投票');
}
export function unitName(stage, unit, stages = []) {
  if (!unit) return '投票场次';
  if(stage.rules?.module==='bracket'&&['moe','medals'].includes(stage.kind))return unit.name;
  if (stage?.kind === 'runoff') {
    const parent = stages.find(s => s.id === stage.parent);
    const original = parent?.units?.find(u => u.id === unit.name);
    const index=stage.units.findIndex(u=>u.id===unit.id);
    const label=original?unitName(parent,original,stages):'本轮';
    return label+'加赛'+(stage.units.length>1?' '+(index+1):'');
  }
  const group=/^([A-D])\s*组$/.exec(unit.name||'');
  if(group)return ['第一组','第二组','第三组','第四组'][group[1].charCodeAt(0)-65];
  return /^[\u4e00-\u9fff\d\s]+$/.test(unit.name || '') ? unit.name : '投票场次';
}
export function readableError(error) {
  if (['storage_error','schema_unavailable','storage_unavailable'].includes(error?.code)) return '数据服务暂时不可用，请稍后重试。';
  if (error?.name === 'TypeError' || !/[\u4e00-\u9fff]/.test(error?.message || '')) return '请求未完成，请检查连接后重试。';
  return error.message;
}
