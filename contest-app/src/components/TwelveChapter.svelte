<script>
  import {contestMotion} from '../twelve-motion.js';
  import {phases,stageName,statusText} from '../presentation.js';
  import {resolveContestTemplate} from '../contest-template.js';
  let {event,view,current,currentPhase}=$props();
  let subject=$derived(event.type==='moe'?'角色':'作品');
  let notes=$derived({overview:'活动信息与参与规则',nomination:`搜索${subject}并提交提名`,qualify:`选择进入正式投票的${subject}`,voting:event.type==='moe'?'选择本场支持的角色':'按本轮规则投票或评分',results:'查看最终排名与处理记录'});
  const template=$derived(resolveContestTemplate(event));
  const art=$derived(view==='overview'?template.emblem:(template.stageArt[view]||template.chibi||template.emblem));
  let index=$derived(phases.findIndex(p=>p.id===view));
  let currentStatus=$derived(event.status==='completed'?'completed':event.status==='paused'?'paused':current?.status||event.status);
</script>
<aside class="twelve-chapter" aria-label="活动信息">
  <div class="chapter-identity"><span>{event.club_name||'主办同好会'}</span><span>{event.type==='moe'?'萌战':'十二器'}</span></div>
  <h1>{event.title}</h1>
  <div class="chapter-current"><span class="chapter-status"><i aria-hidden="true"></i>{statusText(currentStatus)}</span><strong>{event.status==='completed'?'活动已结束':stageName(current,event.stages)}</strong></div>
  {#if current?.deadline&&event.status!=='completed'}<p class="chapter-deadline">提醒时间<time datetime={new Date(current.deadline*1000).toISOString()}>{new Date(current.deadline*1000).toLocaleString('zh-CN')}</time></p>{/if}
  <div class="chapter-art" aria-hidden="true"><div class="chapter-orbit"></div>{#key view}<img use:contestMotion={{enabled:true,key:view}} src={art} alt=""/>{/key}</div>
  <div class="chapter-caption"><span class="chapter-number">{String(index+1).padStart(2,'0')}</span><div><strong>{phases[index]?.label}</strong><p>{notes[view]}</p></div></div>
  <dl class="chapter-facts"><dt>参与方式</dt><dd>{{anonymous:'直接匿名',code:'参与码',account:'平台账号'}[event.rules.identity]}</dd><dt>正式入选</dt><dd>{event.rules.count} {event.type==='moe'?'名角色':'部作品'}</dd><dt>计票方式</dt><dd>{event.type==='moe'?'一对一淘汰':event.rules.mode==='score'?'整数评分':'限选投票'}</dd></dl>
  <span class="chapter-position">{view===currentPhase?'正在查看当前阶段':'阶段回看与预览'}</span>
</aside>
