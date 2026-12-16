import { cp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const packageRoot = path.join(root, 'club-manager-react');
const distRoot = path.join(packageRoot, 'dist');
const distAssets = path.join(distRoot, 'club-manager-assets');
const target = path.join(root, 'admin', 'club-manager-assets');
const managerShellPath = path.join(root, 'admin', 'club_manager.html');
const workspaceShellPath = path.join(root, 'admin', 'contests', 'workspace.html');
const manifestPath = path.join(target, '.generated-assets.json');
const viteManifestPath = path.join(distRoot, '.vite', 'manifest.json');
const legacyWorkspaceShell = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="robots" content="noindex">
  <title>前往活动中控 · VNFest</title>
  <style>
    :root { color-scheme: light; }
    * { box-sizing: border-box; }
    body {
      display: grid;
      min-height: 100vh;
      margin: 0;
      padding: 24px;
      place-items: center;
      background: #f7f7f6;
      color: #282828;
      font: 14px/1.7 system-ui, "Microsoft YaHei", sans-serif;
    }
    main { width: min(100%, 520px); }
    .eyebrow {
      margin: 0 0 12px;
      color: #777774;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: .08em;
    }
    .card {
      padding: 28px;
      border: 1px solid #dededa;
      border-radius: 12px;
      background: #fff;
    }
    .mark {
      display: grid;
      width: 36px;
      height: 36px;
      margin-bottom: 18px;
      place-items: center;
      border: 1px solid #cfcfcb;
      border-radius: 999px;
      color: #555552;
      font-weight: 700;
    }
    h1 { margin: 0 0 8px; font-size: 24px; line-height: 1.35; letter-spacing: -.02em; }
    p { margin: 0; color: #686866; }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 22px; }
    .pill {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-height: 36px;
      padding: 0 16px;
      border: 1px solid #cfcfcb;
      border-radius: 999px;
      background: #fff;
      color: #2d2d2b;
      font-weight: 600;
      text-decoration: none;
    }
    .pill:hover { background: #f0f0ed; }
    .pill.primary { border-color: #303030; background: #303030; color: #fff; }
    .pill.primary:hover { background: #202020; }
    [hidden] { display: none !important; }
  </style>
</head>
<body>
  <main>
    <p class="eyebrow">VNFest · 活动管理</p>
    <section class="card" aria-live="polite">
      <div class="mark" aria-hidden="true">↗</div>
      <h1 id="title">正在前往活动中控</h1>
      <p id="detail">正在核对活动信息和管理权限，请稍候。</p>
      <div id="actions" class="actions" hidden>
        <a class="pill primary" href="/admin/club_manager.html?tab=vote_projects">返回赛事活动</a>
        <a class="pill" href="/contests/">前往活动大厅</a>
        <a id="login" class="pill" hidden>登录 / 切换账号</a>
      </div>
    </section>
  </main>
  <script>
    (() => {
      const eventId = new URLSearchParams(location.search).get('event');
      if (!eventId) {
        location.replace('/admin/club_manager.html?tab=vote_projects');
        return;
      }
      const title = document.getElementById('title');
      const detail = document.getElementById('detail');
      const actions = document.getElementById('actions');
      const login = document.getElementById('login');
      function fail(heading, message, canLogin) {
        title.textContent = heading;
        detail.textContent = message;
        actions.hidden = false;
        if (canLogin) {
          login.hidden = false;
          login.href = '/login.html?redirect=' + encodeURIComponent(location.href);
        }
      }
      fetch('/api/contests/v1/events/' + encodeURIComponent(eventId) + '/manage', {
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      }).then(async (response) => {
        let payload = null;
        try { payload = await response.json(); } catch (error) {}
        const data = payload && payload.success ? payload.data : null;
        if (response.ok && data && (data.slug || data.id)) {
          location.replace('/contests/' + encodeURIComponent(data.slug || data.id) + '/?view=admin');
          return;
        }
        if (response.status === 403) {
          fail('无法进入活动管理', '请确认已登录，并且当前账号拥有该活动的管理权限。', true);
        } else if (response.status === 404) {
          fail('活动不存在或尚未发布', '请返回赛事活动页检查活动是否仍然存在。', false);
        } else {
          fail('无法进入活动管理', (payload && payload.message) || '请稍后重试。', false);
        }
      }).catch(() => {
        fail('暂时无法连接服务', '请检查网络连接后重试。', false);
      });
    })();
  </script>
</body>
</html>
`;

async function listFiles(dir, prefix = '') {
  const result = [];
  for (const name of await readdir(dir)) {
    const absolute = path.join(dir, name);
    const relative = path.join(prefix, name);
    const info = await stat(absolute);
    if (info.isDirectory()) result.push(...await listFiles(absolute, relative));
    else result.push(relative.replaceAll('\\', '/'));
  }
  return result;
}

function collectCss(manifest, key, seen = new Set(), result = []) {
  if (!key || seen.has(key) || !manifest[key]) return result;
  seen.add(key);
  const chunk = manifest[key];
  for (const file of chunk.css || []) {
    if (!result.includes(file)) result.push(file);
  }
  for (const imported of chunk.imports || []) collectCss(manifest, imported, seen, result);
  return result;
}

function assetRelative(file) {
  const prefix = 'club-manager-assets/';
  if (!file.startsWith(prefix)) throw new Error(`Unexpected Vite asset path: ${file}`);
  return file.slice(prefix.length);
}

const files = await listFiles(distAssets);
const viteManifest = JSON.parse(await readFile(viteManifestPath, 'utf8'));
const managerEntry = viteManifest['index.html'];
if (!managerEntry) throw new Error('Vite manifest is missing the manager entry');

const emittedCss = files
  .filter((relative) => relative.endsWith('.css'))
  .map((relative) => `club-manager-assets/${relative}`);
const managerCss = collectCss(viteManifest, 'index.html');
if (!managerCss.length) managerCss.push(...emittedCss);
for (const relative of [
  assetRelative(managerEntry.file),
  ...managerCss.map(assetRelative),
]) {
  if (!files.includes(relative)) throw new Error(`Referenced Vite asset is missing: ${relative}`);
}

await mkdir(target, { recursive: true });
let previous = [];
try {
  previous = JSON.parse(await readFile(manifestPath, 'utf8'));
} catch {
  /* First managed build: preserve every pre-existing asset. */
}
for (const relative of previous.filter((name) => !files.includes(name))) {
  const stale = path.resolve(target, relative);
  if (stale.startsWith(`${path.resolve(target)}${path.sep}`)) await rm(stale, { force: true });
}
for (const relative of files) {
  const destination = path.join(target, relative);
  await mkdir(path.dirname(destination), { recursive: true });
  await cp(path.join(distAssets, relative), destination, { force: true });
}
await writeFile(manifestPath, `${JSON.stringify(files, null, 2)}\n`, 'utf8');

let managerShell = await readFile(managerShellPath, 'utf8');
managerShell = managerShell
  .replace(/^[ \t]*<link\b[^>]*club-manager-assets\/[^>]*>\r?\n?/gm, '')
  .replace(/^[ \t]*<script\b[^>]*club-manager-assets\/[^>]*><\/script>\r?\n?/gm, '');
const managerCssTags = managerCss
  .map((file) => `  <link rel="stylesheet" href="./club-manager-assets/${assetRelative(file)}">`)
  .join('\n');
const managerJsTag = `  <script type="module" src="./club-manager-assets/${assetRelative(managerEntry.file)}"></script>`;
managerShell = managerShell
  .replace('</head>', `${managerCssTags}\n</head>`)
  .replace('</body>', `${managerJsTag}\n</body>`);
await writeFile(managerShellPath, managerShell, 'utf8');

await mkdir(path.dirname(workspaceShellPath), { recursive: true });
await writeFile(workspaceShellPath, legacyWorkspaceShell, 'utf8');

for (const relative of [
  assetRelative(managerEntry.file),
  ...managerCss.map(assetRelative),
]) {
  await stat(path.join(target, relative));
}

console.log(
  `club_manager.html -> ${assetRelative(managerEntry.file)} (+${managerCss.length} css); `
  + `workspace.html compatibility entry -> activity control centre; copied ${files.length} assets.`,
);
