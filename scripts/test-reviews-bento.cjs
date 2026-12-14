// 审核卡片 bento 交互的视觉与行为验证。
// electron.exe scripts/test-reviews-bento.cjs
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');

app.on('window-all-closed', () => {});

const root = path.resolve(__dirname, '..');
const outDir = path.resolve(root, '..', '_reviews-bento-review');
const wait = ms => new Promise(r => setTimeout(r, ms));
const BASE = process.env.REVIEWS_PREVIEW_URL || 'http://127.0.0.1:8795/admin/reviews.html';

const report = { checks: [], failures: [], errors: [] };
function check(v, name) {
  if (v) { report.checks.push(name); console.log('PASS ' + name); }
  else { report.failures.push(name); console.log('FAIL ' + name); }
}

let win;
const run = code => win.webContents.executeJavaScript(code, true);

async function shot(name, clip) {
  await wait(150);
  const image = clip ? await win.webContents.capturePage(clip) : await win.webContents.capturePage();
  fs.writeFileSync(path.join(outDir, name), image.toPNG());
  console.log('SHOT ' + name);
}

app.whenReady().then(async () => {
  fs.mkdirSync(outDir, { recursive: true });

  win = new BrowserWindow({
    width: 1600, height: 1000, useContentSize: true, show: false,
    webPreferences: {
      partition: 'reviews-bento-' + Date.now(),
      nodeIntegration: false, contextIsolation: true,
      offscreen: true, backgroundThrottling: false
    }
  });
  win.webContents.setFrameRate(60);
  win.webContents.on('console-message', (_e, level, message) => {
    if (level >= 2 && !/Failed to load resource|net::ERR/.test(message)) report.errors.push(message);
  });
  win.webContents.on('render-process-gone', (_e, d) => report.errors.push('render-gone ' + JSON.stringify(d)));

  await win.loadURL(BASE);
  await wait(1800);

  // 切到审核中心
  await run(`(function(){ if (typeof switchModule === 'function') { switchModule('review'); return true; } return false; })()`);
  await wait(1600);
  await shot('01-review-baseline.png');

  check(await run(`document.querySelectorAll('#reviewListContainer .review-card').length > 0`), '审核卡片已渲染');
  check(await run(`document.getElementById('reviewListContainer').classList.contains('review-list--bento')`), '列表已挂上 bento 容器类');
  check(await run(`document.querySelectorAll('#reviewListContainer .review-card .mb-light').length > 0`), '每张卡片插入了聚光层');
  check(await run(`document.querySelectorAll('#reviewListContainer .review-card .mb-border').length > 0`), '每张卡片插入了边缘辉光层');

  // 模拟指针悬停到第一张卡片中部，验证变量被写入
  const box = await run(`(function(){
    const c = document.querySelector('#reviewListContainer .review-card');
    const r = c.getBoundingClientRect();
    return { x: Math.round(r.left + r.width*0.5), y: Math.round(r.top + r.height*0.45), w: Math.round(r.width), h: Math.round(r.height) };
  })()`);
  await win.webContents.sendInputEvent({ type: 'mouseMove', x: box.x - 140, y: box.y - 90 });
  await wait(60);
  await win.webContents.sendInputEvent({ type: 'mouseMove', x: box.x, y: box.y });
  await wait(700);

  const vars = await run(`(function(){
    const c = document.querySelector('#reviewListContainer .review-card');
    const s = getComputedStyle(c);
    return { hot: s.getPropertyValue('--mb-hot').trim(), near: s.getPropertyValue('--mb-near').trim(),
             x: s.getPropertyValue('--mb-x').trim(), ry: s.getPropertyValue('--mb-ry').trim(),
             cls: c.className };
  })()`);
  check(parseFloat(vars.hot) > 0.3, '悬停后聚光强度上升（--mb-hot=' + vars.hot + '）');
  check(parseFloat(vars.near) > 0.3, '悬停后边缘辉光可见（--mb-near=' + vars.near + '）');
  check(vars.cls.indexOf('is-hot') !== -1, '卡片被标记为 is-hot');
  await shot('02-hover-glow.png', { x: box.x - box.w / 2 - 40, y: box.y - box.h / 2 - 30, width: box.w + 80, height: box.h + 60 });

  // 点击产生波纹：用真实 PointerEvent 派发，offscreen 下 sendInputEvent 不保证产生 pointerdown
  const down = await run(`(function(){
    const c = document.querySelector('#reviewListContainer .review-card');
    const r = c.getBoundingClientRect();
    const opts = { bubbles: true, cancelable: true, clientX: Math.round(r.left + r.width*0.5), clientY: Math.round(r.top + r.height*0.45), pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, buttons: 1 };
    const ev = new PointerEvent('pointerdown', opts);
    const ok = c.dispatchEvent(ev);
    return { ok, hasPressed: c.classList.contains('is-pressed'), inlineWr: c.style.getPropertyValue('--mb-wr') };
  })()`);
  console.log('DEBUG down=' + JSON.stringify(down));
  await wait(180);
  const waveNow = await run(`(function(){
    const c = document.querySelector('#reviewListContainer .review-card');
    const s = getComputedStyle(c);
    return { wr: s.getPropertyValue('--mb-wr').trim(), wa: s.getPropertyValue('--mb-wa').trim() };
  })()`);
  check(parseFloat(waveNow.wr) > 10, '点击后波纹半径展开（--mb-wr=' + waveNow.wr + '）');
  check(parseFloat(waveNow.wa) > 0.05, '点击后波纹可见（--mb-wa=' + waveNow.wa + '）');
  await shot('03-click-wave.png', { x: box.x - box.w / 2 - 40, y: box.y - box.h / 2 - 30, width: box.w + 80, height: box.h + 60 });

  // 程序化波纹（审批反馈走这条路径）
  const burst = await run(`(function(){
    const c = document.querySelector('#reviewListContainer .review-card');
    reviewBento.burst(c);
    return true;
  })()`);
  await wait(120);
  const burstVars = await run(`(function(){
    const c = document.querySelector('#reviewListContainer .review-card');
    return { wr: getComputedStyle(c).getPropertyValue('--mb-wr').trim(), wa: getComputedStyle(c).getPropertyValue('--mb-wa').trim() };
  })()`);
  check(burst && parseFloat(burstVars.wr) > 10, '审批反馈可发射程序化波纹（--mb-wr=' + burstVars.wr + '）');

  // 移开后状态复位
  await win.webContents.sendInputEvent({ type: 'mouseMove', x: 5, y: 5 });
  await wait(900);
  const after = await run(`(function(){
    const c = document.querySelector('#reviewListContainer .review-card');
    const s = getComputedStyle(c);
    return { hot: parseFloat(s.getPropertyValue('--mb-hot')) || 0, hot2: c.classList.contains('is-hot') };
  })()`);
  check(after.hot < 0.2 && !after.hot2, '指针离开后聚光回落');

  // 辉光颜色跟随主题种子色
  const glow = await run(`getComputedStyle(document.documentElement).getPropertyValue('--mb-glow-rgb').trim()`);
  check(/^\d+, ?\d+, ?\d+$/.test(glow), '辉光色已从种子色解析为 rgb（' + glow + '）');

  // 切 tab 后新卡片仍然带光效层
  await run(`(function(){ if (typeof switchReviewTab === 'function') switchReviewTab('event'); return true; })()`);
  await wait(1400);
  const stillOk = await run(`(function(){
    const n = document.querySelectorAll('#reviewListContainer .review-card').length;
    const l = document.querySelectorAll('#reviewListContainer .review-card .mb-light').length;
    return { n, l };
  })()`);
  check(stillOk.n > 0 && stillOk.l === stillOk.n, '切换 tab 重绘后光效层仍完整（' + stillOk.l + '/' + stillOk.n + '）');

  await run(`(function(){ if (typeof switchReviewTab === 'function') switchReviewTab('club'); return true; })()`);
  await wait(1400);
  await shot('04-review-final.png');

  // 窄屏
  win.setContentSize(900, 900);
  await wait(700);
  await shot('05-narrow.png');
  check(await run('document.documentElement.scrollWidth <= window.innerWidth + 1'), '窄屏无横向溢出');

  report.summary = {
    checks: report.checks.length,
    failures: report.failures.length,
    errors: report.errors.length
  };
  fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2));
  console.log('\n==== SUMMARY ====');
  console.log(JSON.stringify(report.summary, null, 2));
  if (report.errors.length) console.log('ERRORS:', JSON.stringify(report.errors.slice(0, 5), null, 2));
  app.exit(0);
});
