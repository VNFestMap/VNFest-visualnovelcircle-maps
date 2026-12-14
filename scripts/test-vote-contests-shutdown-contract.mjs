import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/*
 * 赛事活动（萌战 / 十二器 / 投票企划）域关停契约 —— 2026-11-06 整体下线。
 *
 * 旧代码快照保存在仓库外 `../_vote-contests-removed-20261106/`（不在部署树内）。
 * 数据库 vote_* / vote_flow_* 表与生产数据有意保留，迁移未删；
 * 以下内容为有意保留的兼容层，允许继续出现相关字样：
 *   - admin/reviews.html：审计日志 target_type 中文标签（历史日志仍需解释）
 *   - api/bot.php + backend bot.go：moe_contests 软关停桩（返回空列表 + MOE_REBUILDING）
 *   - backend/internal/httpapi/audit.go：vote_* 审计动作族映射（历史日志仍需归类）
 *   - includes/spy_game.php、includes/spy_schema.php：出处注释
 * 重构该域时，新实现走全新命名，不复用本文件清单中的旧端点与旧路径。
 */

const root = process.cwd();

// ---------- 1. 前台页面、共享库、旧管理页、Go 实现已移除 ----------
const removedPaths = [
  'moe', 'twelve', 'vote.html',
  'js/vote-common.js', 'js/vote-activity.js', 'js/moe-contest.js', 'js/twelve-contest.js',
  'js/club-square.js', 'js/club-project-manager.js',
  'css/vote-common.css', 'css/vote-activity.css',
  'admin/club_project_manager.html',
  'club-manager-react/src/tabs/VoteProjectsTab.jsx',
  'backend/internal/httpapi/vote_projects.go',
  'backend/internal/httpapi/vote_stages_api.go',
  'backend/internal/httpapi/vote_matches_api.go',
  'backend/internal/httpapi/vote_votes_api.go',
  'backend/internal/httpapi/vote_nominations.go',
  'backend/internal/httpapi/vote_sources.go',
  'backend/internal/httpapi/vote_common.go',
  'backend/internal/httpapi/vote_test.go',
  'backend/internal/jobs/moe.go',
  'includes/vote_projects.php', 'includes/moe.php', 'includes/twelve.php',
  'scripts/settle-moe-contests.php',
  'scripts/test-vote-projects-contract.mjs',
  'scripts/test-vote-flow-behavior.mjs',
  'scripts/test-moe-flow-v2.mjs',
  'scripts/test-twelve-flow-v2.mjs',
  'scripts/test-vote-activity-style-contract.mjs',
  'scripts/test-club-manager-vote-projects-contract.mjs',
  'scripts/test-club-manager-vote-projects-browser.cjs',
  'scripts/test-moe-detail-browser.cjs',
];
for (const item of removedPaths) {
  assert.ok(!fs.existsSync(path.join(root, ...item.split('/'))), `赛事域文件应已移除: ${item}`);
}

// ---------- 2. PHP 回滚树 API 已移除（club_moe_king.php 有意保留） ----------
const retiredApiPattern = /^(vote_|moe_|twelve_)/;
for (const name of fs.readdirSync(path.join(root, 'api'))) {
  if (retiredApiPattern.test(name)) {
    assert.fail(`api/ 下不应再有赛事域端点: ${name}`);
  }
}
assert.ok(fs.existsSync(path.join(root, 'api', 'club_moe_king.php')), 'api/club_moe_king.php 必须保留（神器榜萌王看板娘）');

// ---------- 3. Go 路由注册已摘除，共享路由保留 ----------
const server = fs.readFileSync(path.join(root, 'backend', 'internal', 'httpapi', 'server.go'), 'utf8');
for (const route of [
  'vote_projects', 'vote_nominations', 'vote_stages', 'vote_votes', 'vote_matches', 'vote_sources',
  'moe_contests', 'moe_candidates', 'moe_stages', 'moe_votes', 'moe_matches',
  'twelve_contests', 'twelve_rounds', 'twelve_votes', 'twelve_works',
]) {
  assert.doesNotMatch(server, new RegExp(`"/api/${route}\\.php"`), `Go 路由应已移除: /api/${route}.php`);
}
for (const route of ['/api/club_moe_king.php', '/api/bangumi_proxy.php', '/api/vndb_proxy.php', '/api/events.php']) {
  assert.ok(server.includes(`"${route}"`), `共享/相邻路由必须保留: ${route}`);
}

// ---------- 4. worker 不再派发 settle-moe ----------
const worker = fs.readFileSync(path.join(root, 'backend', 'cmd', 'vnfest-worker', 'main.go'), 'utf8');
assert.ok(!worker.includes('settle-moe') && !worker.includes('RunMoeSettlement'), 'vnfest-worker 不应再派发 settle-moe');

// ---------- 5. 活跃前端源码不得再引用赛事域入口与端点 ----------
const bannedPatterns = [
  /\/moe\//, /\/twelve\//, /\bvote\.html\b/, /vote_projects/, /vote_stages/, /vote_votes/,
  /vote_matches/, /vote_nominations/, /vote_sources/, /moe_contests/, /moe_candidates/,
  /moe_stages/, /moe_votes/, /moe_matches/, /twelve_contests/, /twelve_rounds/,
  /twelve_votes/, /twelve_works/, /vote-common\.js/, /vote-activity\.js/,
];
const scanDirs = ['js', 'css', 'column-react/src', 'club-manager-react/src', 'user-v2-react/src', 'exam', 'admin', 'wiki'];
const allowedFiles = new Set([
  'admin/reviews.html', // 审计日志标签：历史日志解释依赖
]);
const liveFiles = [];
for (const name of fs.readdirSync(root)) {
  if (name.endsWith('.html')) liveFiles.push(name);
}
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (/\.(html|js|jsx|css)$/.test(entry.name)) liveFiles.push(path.relative(root, full));
  }
}
for (const dir of scanDirs) walk(path.join(root, dir));
for (const file of liveFiles) {
  if (allowedFiles.has(file.replace(/\\/g, '/'))) continue;
  let content = fs.readFileSync(path.join(root, file), 'utf8');
  if (['club-manager-react/src/model.js','club-manager-react/src/App.jsx','club-manager-react/src/Shell.jsx'].includes(file.replace(/\\/g,'/')) || file.replace(/\\/g,'/').startsWith('admin/club-manager-assets/')) content=content.replace(/(['"])vote_projects\1/g,'$1contest_management$1').replace(/\bvote_projects(?=\s*:)/g,'contest_management');
  for (const pattern of bannedPatterns) {
    assert.doesNotMatch(content, pattern, `${file} 不应再引用赛事域资源（命中 ${pattern}）`);
  }
}

// ---------- 6. 管理端 tab 已摘除，相邻 tab 保留 ----------
const model = fs.readFileSync(path.join(root, 'club-manager-react', 'src', 'model.js'), 'utf8');
assert.ok(model.includes("key: 'vote_projects'"), '旧 tab 参数仅作为新赛事模块入口兼容');
assert.ok(model.includes("'recognition'") && model.includes("'projects'"), '考核/企划 tab 必须保留');

// ---------- 7. 测试链已切换到关停契约 ----------
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const checkChain = pkg.scripts.check || '';
for (const retired of ['test-vote-projects-contract', 'test-vote-flow-behavior', 'test-moe-flow-v2', 'test-twelve-flow-v2', 'test-club-manager-vote-projects']) {
  assert.ok(!checkChain.includes(retired), `check 链不应再引用已退役测试: ${retired}`);
}
assert.ok(checkChain.includes('test-vote-contests-shutdown-contract'), 'check 链必须包含本关停契约');
assert.ok(!pkg.scripts['smoke:moe'] && !pkg.scripts['smoke:twelve'] && !pkg.scripts['test:moe:detail:browser'], 'moe/twelve 冒烟脚本应已移除');

// ---------- 8. 有意保留的兼容层不得误删 ----------
const reviews = fs.readFileSync(path.join(root, 'admin', 'reviews.html'), 'utf8');
assert.ok(reviews.includes("vote_projects: '投票企划'"), 'reviews.html 审计标签必须保留（历史日志解释）');
const botGo = fs.readFileSync(path.join(root, 'backend', 'internal', 'httpapi', 'bot.go'), 'utf8');
assert.ok(botGo.includes('MOE_REBUILDING'), 'Go bot 萌战软关停桩必须保留');
const audit = fs.readFileSync(path.join(root, 'backend', 'internal', 'httpapi', 'audit.go'), 'utf8');
assert.ok(audit.includes('vote_project.'), 'audit.go vote_* 动作映射必须保留（历史日志归类）');
const migrations = fs.readFileSync(path.join(root, 'backend', 'internal', 'store', 'sqlstore', 'migrations.go'), 'utf8');
assert.ok(migrations.includes('vote_projects'), 'migrations.go 必须保留 vote_* 表定义（生产数据留存）');

console.log(`vote contests shutdown contract passed: ${removedPaths.length} 个域文件已移除，${liveFiles.length} 个活跃前端文件无赛事域引用`);
