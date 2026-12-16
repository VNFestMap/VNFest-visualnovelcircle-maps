import {cp, mkdir, readdir, readFile, rm, writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const appDir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(appDir, '..');
const dist = path.join(appDir, 'dist');

// Earlier builds shipped club-specific artwork as global defaults. Remove
// those stale generated folders so only neutral templates remain public.
for (const legacy of ['yanqi', 'chibi']) {
  await rm(path.join(root, 'contest-assets', legacy), {recursive: true, force: true});
  await rm(path.join(dist, legacy), {recursive: true, force: true});
}

// Astro copies public files to dist/<name>; the runtime serves them under
// contest-assets so they travel with the rest of the contest bundle.
await mkdir(path.join(dist, 'contest-assets'), {recursive: true});
await cp(
  path.join(appDir, 'public/templates'),
  path.join(dist, 'contest-assets/templates'),
  {recursive: true},
);

const rootAssets = path.join(root, 'contest-assets');
await mkdir(rootAssets, {recursive: true});
const currentAssets = new Set(await readdir(path.join(dist, 'contest-assets')));
for (const entry of await readdir(rootAssets, {withFileTypes: true})) {
  if (entry.isFile() && /\.(?:js|css)$/.test(entry.name) && !currentAssets.has(entry.name)) {
    await rm(path.join(rootAssets, entry.name), {force: true});
  }
}
// Templates are generated from public/templates, not user uploads.
await rm(path.join(rootAssets, 'templates'), {recursive: true, force: true});

for (const name of ['admin/contests', 'contest-assets']) {
  const target = path.join(root, name);
  await mkdir(target, {recursive: true});
  await cp(path.join(dist, name), target, {recursive: true});
}

await mkdir(path.join(root, 'contests'), {recursive: true});
await cp(
  path.join(dist, 'contests.html'),
  path.join(root, 'contests/index.html'),
);
await cp(
  path.join(dist, 'admin/contests.html'),
  path.join(root, 'admin/contests/index.html'),
);

const manifest = [];
for (const file of [
  'admin/contests/index.html',
  'admin/contests/moe.html',
  'admin/contests/twelve.html',
  'contests/index.html',
]) {
  manifest.push(file);
  const text = await readFile(path.join(root, file), 'utf8');
  if (/https?:\/\/[^"']+\.js/.test(text)) throw new Error('remote script in build');
}
await writeFile(
  path.join(appDir, 'build-manifest.json'),
  JSON.stringify({
    entries: manifest,
    assets: 'contest-assets',
    shirone: '5c6a4195c6f8e8346194b1eef28da126c8cdff18',
  }, null, 2),
);

await mkdir(path.join(root, 'contest-assets/licenses'), {recursive: true});
await cp(
  path.join(appDir, 'src/components/shirone/LICENSE.txt'),
  path.join(root, 'contest-assets/licenses/Shirone.txt'),
);
for (const name of [
  'svelte',
  'astro',
  'qrcode',
  '@material/material-color-utilities',
  '@iconify/svelte',
]) {
  for (const file of ['LICENSE', 'LICENSE.txt', 'LICENSE.md']) {
    try {
      await cp(
        path.join(appDir, 'node_modules', name, file),
        path.join(
          root,
          'contest-assets/licenses',
          `${name.replaceAll('/', '-')}.txt`,
        ),
      );
      break;
    } catch {
      // Some packages use a differently named license file.
    }
  }
}
