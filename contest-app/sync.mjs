import {cp,mkdir,readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
const root=path.resolve('..');
for(const name of ['admin/contests','contest-assets']){await mkdir(path.join(root,name),{recursive:true});await cp(path.join('dist',name),path.join(root,name),{recursive:true});}
await mkdir(path.join(root,'contests'),{recursive:true});await cp('dist/contests.html',path.join(root,'contests/index.html'));await cp('dist/admin/contests.html',path.join(root,'admin/contests/index.html'));
await mkdir(path.join(root,'contest-assets/chibi'),{recursive:true});await cp('public/chibi',path.join(root,'contest-assets/chibi'),{recursive:true});
const manifest=[];for(const file of ['admin/contests/index.html','admin/contests/moe.html','admin/contests/twelve.html','contests/index.html']){manifest.push(file);const text=await readFile(path.join(root,file),'utf8');if(/https?:\/\/[^"']+\.js/.test(text))throw Error('remote script in build')}
await writeFile('build-manifest.json',JSON.stringify({entries:manifest,assets:'contest-assets',shirone:'5c6a4195c6f8e8346194b1eef28da126c8cdff18'},null,2));

await mkdir(path.join(root,'contest-assets/licenses'),{recursive:true});
await cp('src/components/shirone/LICENSE.txt',path.join(root,'contest-assets/licenses/Shirone.txt'));
for(const name of ['svelte','astro','qrcode','@material/material-color-utilities','@iconify/svelte']){for(const file of ['LICENSE','LICENSE.txt','LICENSE.md']){try{await cp(path.join('node_modules',name,file),path.join(root,'contest-assets/licenses',name.replaceAll('/','-')+'.txt'));break}catch{}}}
