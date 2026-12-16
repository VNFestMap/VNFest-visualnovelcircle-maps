import assert from 'node:assert/strict';
import fs from 'node:fs';
import { contestRulesLocked } from '../contest-app/src/admin/adminModel.js';
import {
  DEFAULT_EMBLEM,
  SHARED_CHIBI,
  SHARED_HERO_IMAGES,
  SHARED_STAGE_ART,
  posterFileName,
  resolveContestTemplate,
  safeTemplateAsset,
  templateCssVariables,
} from '../contest-app/src/contest-template.js';

const read = (file) => fs.readFileSync(file, 'utf8');

for (const file of ['admin/contests/index.html', 'admin/contests/moe.html', 'admin/contests/twelve.html', 'contests/index.html']) {
  const html = read(file);
  assert.doesNotMatch(html, /https?:\/\/[^"']+\.js/);
  if (['admin/contests/moe.html', 'contests/index.html'].includes(file)) {
    assert.match(html, /contest-assets\//);
    for (const match of html.matchAll(/(?:src|href)="(\/contest-assets\/[^"?]+)"/g)) {
      assert(fs.existsSync(match[1].slice(1)), `Missing asset ${match[1]}`);
    }
  }
}
assert.match(read('admin/contests/index.html'), /\/admin\/club_manager\.html\?tab=vote_projects/);
assert.match(read('admin/contests/twelve.html'), /\/admin\/contests\/workspace\.html\?event=/);
assert.match(read('admin/contests/studio.html'), /\/admin\/contests\/workspace\.html\?event=/);
const compatibilityShell = read('admin/contests/workspace.html');
assert.doesNotMatch(compatibilityShell, /club-manager-assets\//);
assert.match(compatibilityShell, /\/api\/contests\/v1\/events\//);
assert.match(compatibilityShell, /\/manage/);
assert.match(compatibilityShell, /\/contests\//);
assert.match(compatibilityShell, /\?view=admin/);
const yanqi = read('contest-app/src/Yanqi.svelte');
assert.match(yanqi, /navigate\('admin'\)/);
assert.match(yanqi, /let canManage=\$derived\(canManageContest\(auth,event\)\)/);
assert.doesNotMatch(yanqi, /canManage=\$derived\(event\.type==='twelve'/);
assert.doesNotMatch(yanqi, /\/admin\/contests\/workspace\.html\?event=/);
assert.match(yanqi, /class="yq-stage-ribbon"/);
assert.match(yanqi, /class="yq-bottom-dock"/);
assert.match(yanqi, /<span>活动中控<\/span>/);
assert.match(yanqi, /<span>活动平台<\/span>/);
assert.match(yanqi, /<span>管理后台<\/span>/);
assert.match(yanqi, /platformPhases/);
assert.match(yanqi, /class="yq-pool work-grid"/);
assert.doesNotMatch(yanqi, /function addFromPool/);
assert.doesNotMatch(yanqi, /class="work-pick"/);

const yanqiStyles = read('contest-app/src/styles/yanqi.css');
assert.match(yanqiStyles, /\.yq \.yq-stage-ribbon/);
assert.match(yanqiStyles, /\.yq \.yq-bottom-dock/);
assert.match(yanqiStyles, /--yq-mobile-nav-space/);
assert.match(yanqiStyles, /clip-path: polygon\(0 0, calc\(100% - 8px\) 0, 100% 50%/);
assert.match(read('contest-app/src/styles/nomination.css'), /padding-bottom: calc\(74px \+ var\(--yq-mobile-nav-space/);
assert.match(yanqi, /不会自动截止/);
assert.doesNotMatch(yanqi, /clock<current\.deadline/);
const adminStagesSource = read('contest-app/src/admin/AdminStages.svelte');
assert.match(adminStagesSource, /提醒时间仅用于提示，到点后不会自动截止/);
assert.match(adminStagesSource, /手动截止并结算/);
assert.match(adminStagesSource, /eventData\.rules\.module==='bracket'/);
assert.match(adminStagesSource, /调整本轮对阵/);
assert.match(adminStagesSource, /本轮对阵与名单/);
assert.doesNotMatch(adminStagesSource, /eventData\.type!=='moe'\|\|stage\.kind==='qualify'/);
assert.doesNotMatch(adminStagesSource, /deadlineOver|\?early=1|\bearly\b/);
assert.doesNotMatch(read('contest-app/src/Participation.svelte'), /clock<selectedStage\.deadline|clock>=selectedStage\.deadline/);
assert.doesNotMatch(read('contest-app/src/Hall.svelte'), /x\.deadline>now|x\.deadline<=now/);

const catalogBrowser = read('contest-app/src/components/CatalogBrowser.svelte');
assert.match(catalogBrowser, /const isMine=/);
assert.match(catalogBrowser, /加入提名/);
assert.match(catalogBrowser, /class:collected=\{isCollected\(item\)\}/);
assert.doesNotMatch(catalogBrowser, /disabled=\{isCollected\(item\)\|\|!canNominate/);

const adminEntries = read('contest-app/src/admin/AdminEntries.svelte');
assert.match(adminEntries, /entry\.nomination_count/);
assert.match(adminEntries, /人提名/);
assert.match(adminEntries, /按名称和原名匹配/);
assert.match(adminEntries, /同一人只计一次/);

const app = read('contest-app/src/App.svelte');
assert.match(app, /components\/shirone\/Button\.svelte/);
assert.match(app, /components\/shirone\/Card\.svelte/);
assert.match(app, /X-Contest-CSRF/);
assert.doesNotMatch(app, /\/api\/(?:vote_|moe_|twelve_)/);
assert.match(app, /e\.source!==parent/);
assert.match(app, /\['light','dark'\]\.includes\(e\.data\.theme\)/);
assert.match(app, /canManageContest/);
assert.match(app, /p\.get\('view'\)==='admin'/);
assert.match(app, /\/manage/);
assert.doesNotMatch(app, /WorkspaceApp/);

const manager = read('club-manager-react/src/tabs/ContestTab.jsx');
assert.doesNotMatch(manager, /<iframe/);
assert.doesNotMatch(manager, /<ContestEditor/);
assert.doesNotMatch(manager, /WorkspaceApp/);
assert.doesNotMatch(manager, /postMessage/);
assert.match(manager, /进入活动中控/);
assert.match(manager, /contestWorkbenchUrl\(/);
assert.match(manager, /item\.type === 'twelve' \|\| item\.type === 'moe'/);
assert.doesNotMatch(read('club-manager-react/vite.config.js'), /workspace\.html/);
assert.doesNotMatch(read('scripts/sync-club-manager-assets.mjs'), /workspaceEntry/);
for (const obsolete of [
  'club-manager-react/workspace.html',
  'club-manager-react/src/workspace.css',
  'club-manager-react/src/workspaceModel.js',
  'club-manager-react/src/tabs/ContestEditor.jsx',
  'club-manager-react/src/workspace/WorkspaceApp.jsx',
]) {
  assert.equal(fs.existsSync(obsolete), false, `manager must not retain the legacy admin workspace: ${obsolete}`);
}

const adminConsole = read('contest-app/src/admin/ContestAdmin.svelte');
for (const moduleName of ['AdminOverview', 'AdminEntries', 'AdminStages', 'AdminCodes', 'AdminAudit']) {
  assert.match(adminConsole, new RegExp(`import ${moduleName} from`), `activity control centre must load ${moduleName}`);
  assert.match(adminConsole, new RegExp(`<${moduleName}\\b`), `activity control centre must mount ${moduleName}`);
}
for (const label of ['概览与配置', '名单整理', '阶段管理', '参与码', '操作记录']) {
  assert.match(adminConsole, new RegExp(label));
}
assert.match(adminConsole, /refreshCurrent\(false, true\)/);
assert.match(adminConsole, /放弃修改并重新加载/);
assert.match(adminConsole, /进入海选前仍可继续调整配置/);
const adminModel = read('contest-app/src/admin/adminModel.js');
assert.match(adminModel, /export function canManageContest/);
assert.match(adminModel, /auth\.role === 'super_admin'/);
assert.match(adminModel, /\['representative', 'manager'\]/);
assert.match(adminModel, /membership\.status === 'active'/);
assert.equal(contestRulesLocked({ status: 'draft' }), false);
assert.equal(contestRulesLocked({
  status: 'active', current: 'nomination',
  stages: [{ id: 'nomination', kind: 'nomination', status: 'open' }],
}), false);
assert.equal(contestRulesLocked({
  status: 'paused', current: 'nomination',
  stages: [{ id: 'nomination', kind: 'nomination', status: 'open' }],
}), false);
assert.equal(contestRulesLocked({
  status: 'active', current: 'nomination',
  stages: [{ id: 'nomination', kind: 'nomination', status: 'settled' }],
}), true);
assert.equal(contestRulesLocked({
  status: 'active', current: 'qualify',
  stages: [{ id: 'qualify', kind: 'qualify', status: 'ready' }],
}), true);
assert.equal(contestRulesLocked({
  status: 'completed', current: 'final',
  stages: [{ id: 'final', kind: 'final', status: 'settled' }],
}), true);

const participation = read('contest-app/src/Participation.svelte');
assert.match(participation, /import ContestAdmin from/);
assert.match(participation, /requested==='admin'/);
assert.match(participation, /canManage/);
assert.match(participation, /onEnterAdmin/);
assert.match(participation, /onLeaveAdmin/);
assert.match(participation, /<ContestAdmin/);
assert.match(participation, /wasCurrent&&view!=='admin'/);
assert.match(read('contest-app/src/admin/AdminEntries.svelte'), /import \{ untrack \} from 'svelte'/);

const activity = read('column-react/src/main.jsx');
assert.match(activity, /function ContestEntrances\(/);
assert.match(activity, /进入萌战/);
assert.match(activity, /进入十二器/);
assert.doesNotMatch(activity, /\/api\/contests\/v1\/events/);
assert.doesNotMatch(activity, /NewContestActivities/);

const adminOverview = read('contest-app/src/admin/AdminOverview.svelte');
assert.match(adminOverview, /方案说明/);
assert.match(adminOverview, /玩法详解/);
assert.match(adminOverview, /角色 1v1 淘汰赛/);
assert.match(adminOverview, /1v1 淘汰赛与决赛阶段/);
assert.match(adminOverview, /八强与半决赛阶段只进行对阵，不混入排位投票/);
assert.match(adminOverview, /决赛阶段同时进行决赛、季军赛与两场排位投票/);
assert.match(adminOverview, /十六强落败的 8 名角色通过排位投票选出第 9–12 名/);
assert.match(adminOverview, /八强落败的 4 名角色通过排位投票确定第 5–8 名/);
assert.match(adminOverview, /提名阶段尚未结束，配置可继续调整/);
assert.match(adminOverview, /保存并应用/);
assert.ok(adminOverview.indexOf('海选规则') < adminOverview.indexOf('正式投票方式'), 'qualify rules should appear before formal voting');

assert.match(participation, /PlacementBallot/);
assert.match(participation, /placementVotes/);
assert.match(read('contest-app/src/components/PlacementBallot.svelte'), /start_rank/);
const bracketSource = read('backend/internal/contest/bracket.go');
assert.match(bracketSource, /GroupVote:\s*true/);
assert.match(bracketSource, /第 5–8 名排位/);
assert.match(bracketSource, /第 9–12 名排位/);

const contestStudio = read('club-manager-react/src/contestStudio.js');
assert.match(contestStudio, /export const CONTEST_MODE_GUIDES/);
for (const mode of ['tier', 'classic', 'direct']) {
  assert.match(contestStudio, new RegExp(`  ${mode}: \\{`));
}
assert.match(contestStudio, /return `\/contests\/\$\{encodeURIComponent\(event\.slug \|\| event\.id\)\}\/\?view=admin`/);
assert.match(adminModel, /export const CONTEST_MODE_GUIDES/);
for (const mode of ['tier', 'classic', 'direct']) {
  assert.match(adminModel, new RegExp(`  ${mode}: \\{`));
}

const presentation = read('contest-app/src/presentation.js');
assert.match(presentation, /export function contestFlow/);
for (const mode of ['tier', 'classic', 'direct']) {
  assert.match(presentation, new RegExp(`case '${mode}'`));
}

assert.match(read('backend/internal/httpapi/contests.go'), /VNFEST_CONTESTS_ENABLED/);
assert.match(read('backend/internal/contest/engine.go'), /func \(e \*Event\) SettingsEditable\(\) bool/);
assert.doesNotMatch(read('backend/internal/contest/engine.go'), /s\.Status != "ready" \|\| \(e\.Rules\.Module == "bracket"/);
const catalogSource = read('backend/internal/httpapi/contest_catalog.go');
assert.match(catalogSource, /description,gender,sex,birthday,age,height,weight,blood_type/);
assert.match(catalogSource, /简体中文名/);
const matchBallotSource = read('contest-app/src/components/MatchBallot.svelte');
assert.match(matchBallotSource, /WorkDetailsDialog/);
assert.match(matchBallotSource, /查看角色详情/);
const finalRankingSource = read('contest-app/src/components/FinalRanking.svelte');
assert.match(finalRankingSource, /\['final','medals'\]/);
assert.match(read('backend/internal/httpapi/contests.go'), /if !e\.SettingsEditable\(\)/);
assert.doesNotMatch(read('backend/internal/httpapi/contests.go'), /开始后规则已锁定/);
assert.match(read('contest-app/src/components/shirone/LICENSE.txt'), /MIT License/);
assert.match(read('contest-app/src/Layout.astro'), /\/js\/vnfest-logo\.js/);
assert.match(read('admin/club_manager.html'), /js\/vnfest-logo\.js/);
assert.match(read('contest-app/src/Participation.svelte'), /history\[push\?'pushState':'replaceState'\]/);
assert.match(read('contest-app/src/styles/refinement.css'), /data-contest-embedded/);

// Event templates must default to neutral artwork and reject another event's uploads.
const neutral = resolveContestTemplate({ id: 'club-b-event', title: '滨海年度作品评选' });
assert.equal(neutral.preset, 'neutral');
assert.equal(neutral.accent, '#e74c3c');
assert.equal(neutral.accentInk, '#bd392c');
assert.deepEqual(resolveContestTemplate({template:{preset:'custom', export_title:'春季'}}).stageArt, SHARED_STAGE_ART);
assert.deepEqual(neutral.heroImages, SHARED_HERO_IMAGES);
assert.equal(neutral.emblem, DEFAULT_EMBLEM);
assert.equal(neutral.exportEmblem, DEFAULT_EMBLEM);
assert.equal(neutral.chibi, SHARED_CHIBI);
assert.deepEqual(neutral.stageArt, SHARED_STAGE_ART);
assert.equal(neutral.exportTitle, '滨海年度作品评选');
assert.equal(neutral.exportSubtitle, 'VNFest · 同好会作品评选');
assert.equal(neutral.exportFooter, '滨海年度作品评选 · 提名阶段');
assert.equal(posterFileName(neutral, '参与者甲'), '滨海年度作品评选-参与者甲.png');
assert.match(templateCssVariables(neutral), /--festival:#[0-9a-f]{6};--festival-ink:#[0-9a-f]{6}/);

const foreignOnly = resolveContestTemplate({
  id: 'club-b-event',
  title: '滨海年度作品评选',
  template: {
    preset: 'custom',
    export_title: '不应采用的外来标题',
    hero_images: ['/uploads/contests/other-event/hero.png'],
    emblem: '/uploads/contests/other-event/emblem.png',
    chibi: '/uploads/contests/other-event/chibi.png',
    stage_art: { nomination: '/uploads/contests/other-event/stage.png' },
  },
});
assert.equal(foreignOnly.preset, 'neutral');
assert.deepEqual(foreignOnly.heroImages, SHARED_HERO_IMAGES);
assert.equal(foreignOnly.emblem, DEFAULT_EMBLEM);
assert.equal(foreignOnly.exportEmblem, DEFAULT_EMBLEM);
assert.equal(foreignOnly.chibi, SHARED_CHIBI);
assert.deepEqual(foreignOnly.stageArt, SHARED_STAGE_ART);
assert.equal(foreignOnly.exportTitle, '滨海年度作品评选');
assert.equal(safeTemplateAsset('/uploads/contests/other-event/hero.png', 'club-b-event'), '');
assert.equal(safeTemplateAsset('/contest-assets/templates/shared/chibi-127.webp', 'club-b-event'), '/contest-assets/templates/shared/chibi-127.webp');

const hostClub = resolveContestTemplate({
  id: 'club-b-event',
  title: '滨海年度作品评选',
  club_logo: '/data/club_avatars/2.png?t=123',
});
assert.equal(hostClub.emblem, hostClub.exportEmblem);
assert.equal(hostClub.exportEmblem, '/data/club_avatars/2.png?t=123');
assert.equal(resolveContestTemplate({ title: '滨海', club_logo: 'javascript:alert(1)' }).exportEmblem, DEFAULT_EMBLEM);

const ownTemplate = resolveContestTemplate({
  id: 'club-b-event',
  title: '滨海年度作品评选',
  template: {
    preset: 'custom',
    export_title: '滨海作品评选',
    export_subtitle: '主办同好会 · 年度投票',
    export_footer: '滨海作品评选 · 提名阶段',
    accent: '#1f6f50',
    hero_images: [
      '/uploads/contests/club-b-event/hero.png',
    ],
    emblem: '/uploads/contests/club-b-event/emblem.png',
    chibi: '/uploads/contests/club-b-event/chibi.png',
    stage_art: {
      nomination: '/uploads/contests/club-b-event/nomination.png',
    },
  },
});
assert.deepEqual(ownTemplate.heroImages, ['/uploads/contests/club-b-event/hero.png']);
assert.equal(ownTemplate.emblem, '/uploads/contests/club-b-event/emblem.png');
assert.equal(ownTemplate.exportEmblem, '/uploads/contests/club-b-event/emblem.png');
assert.equal(ownTemplate.chibi, '/uploads/contests/club-b-event/chibi.png');
assert.deepEqual(ownTemplate.stageArt, { nomination: '/uploads/contests/club-b-event/nomination.png' });
assert.equal(ownTemplate.exportTitle, '滨海作品评选');
assert.equal(ownTemplate.exportFooter, '滨海作品评选 · 提名阶段');
assert.equal(ownTemplate.exportSubtitle, '主办同好会 · 年度投票');
assert.equal(posterFileName(ownTemplate, '参与者乙'), '滨海作品评选-参与者乙.png');
assert.match(ownTemplate.accentHighlight, /^#[0-9a-f]{6}$/);

for (const asset of [
  DEFAULT_EMBLEM,
  ...SHARED_HERO_IMAGES,
  SHARED_CHIBI,
  ...Object.values(SHARED_STAGE_ART),
  '/contest-assets/templates/shared/chibi-134.webp',
]) {
  const relative = asset.slice(1);
  assert.ok(fs.existsSync(relative), `Missing shared template asset ${relative}`);
  if (asset.endsWith('.svg')) {
    assert.doesNotMatch(fs.readFileSync(relative, 'utf8'), /盐城|盐器|yanqi/i);
  }
}
assert.equal(DEFAULT_EMBLEM, '/contest-assets/templates/shared/chibi-101.webp');
assert.equal(fs.existsSync('contest-app/public/templates/neutral/emblem.svg'), false, 'Self-designed neutral emblem must be removed from public assets');
assert.equal(fs.existsSync('contest-assets/templates/neutral/emblem.svg'), false, 'Self-designed neutral emblem must be removed from the built site');
for (const removed of ['contest-app/public/yanqi', 'contest-app/public/chibi', 'contest-assets/yanqi', 'contest-assets/chibi']) {
  assert.equal(fs.existsSync(removed), false, `Club-specific default assets must not ship globally: ${removed}`);
}
for (const file of [
  'contest-app/src/Hall.svelte',
  'contest-app/src/Yanqi.svelte',
  'contest-app/src/Participation.svelte',
  'contest-app/src/App.svelte',
  'contest-app/src/nomination-export.js',
  'contest-app/src/components/NominationWorkspace.svelte',
  'contest-app/src/components/TwelveChapter.svelte',
]) {
  const source = read(file);
  assert.doesNotMatch(source, /\/contest-assets\/(?:yanqi|chibi)\b|十二盐器|盐城工学院|poster-emblem\.png/, `Club-specific default leak in ${file}`);
}
assert.match(yanqi, /resolveContestTemplate/);
assert.match(yanqi, /template\.heroImages/);
assert.match(yanqi, /template\.stageArt/);
assert.match(yanqi, /phase-mark/);
const tierVoteSource = read('contest-app/src/components/TierVote.svelte');
assert.match(tierVoteSource, /class="tier-item"/);
assert.match(tierVoteSource, /variant="tier-thumb"/);
assert.match(tierVoteSource, /class="tier-slot"/);
assert.match(tierVoteSource, /\.tier-item :global\(\.entry-media\.tier-thumb\)/);
const exporter = read('contest-app/src/nomination-export.js');
for (const field of ['template.emblem', 'template.exportEmblem', 'template.chibi', 'template.exportTitle', 'template.exportSubtitle', 'template.exportFooter']) {
  assert.match(exporter, new RegExp(field.replace('.', '\\.')), `poster must render ${field}`);
}
assert.doesNotMatch(exporter, /#f4d184|#fffdf8/);
const nominationWorkspace = read('contest-app/src/components/NominationWorkspace.svelte');
assert.match(nominationWorkspace, /posterFileName\(posterTemplate/);
assert.doesNotMatch(nominationWorkspace, /十二盐器-/);
assert.match(adminOverview, /活动模板与导出/);
assert.doesNotMatch(adminOverview, /上传图片后自动填入地址|<input\s+maxlength="600"/);
assert.match(adminOverview, /class="ad-template-asset-state"/);
assert.match(adminOverview, /class="ad-asset-remove"/);
assert.match(adminOverview, /替换图片/);
assert.match(adminOverview, /uploads\?event_id=/);
assert.match(adminOverview, /平台默认模板/);
assert.match(adminOverview, /draftTemplate\.exportEmblem/);
assert.match(read('contest-app/sync.mjs'), /legacy of \['yanqi', 'chibi'\]/);
const engineSource = read('backend/internal/contest/engine.go');
assert.match(engineSource, /type Template struct/);
assert.match(engineSource, /func \(t Template\) Validate/);
assert.match(engineSource, /utf8\.RuneCountInString/);
assert.match(engineSource, /uploads\/contests\//);
assert.doesNotMatch(engineSource, /now\s*>=\s*s\.Deadline|now\s*<\s*s\.Deadline/);
const contestAPI = read('backend/internal/httpapi/contests.go');
assert.match(contestAPI, /path == "uploads"/);
assert.match(contestAPI, /r\.URL\.Query\(\)\.Get\("event_id"\)/);
assert.match(contestAPI, /e\.SettingsEditable\(\)/);
assert.match(contestAPI, /contestUpload/);
assert.doesNotMatch(contestAPI, /time\.Now\(\)\.Unix\(\)\s*>=\s*st\.Deadline|e\.NominationDeadline\s*=\s*now\b/);
assert.doesNotMatch(contestAPI, /query\(\)\.Get\("early"\)/);

console.log('Contest integration and neutral template contract passed: manager only creates and enters events, the activity control centre owns follow-up operations, templates are per-event with neutral defaults, and legacy entries redirect internally');
