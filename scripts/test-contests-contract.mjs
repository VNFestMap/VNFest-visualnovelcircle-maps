import assert from 'node:assert/strict';
import fs from 'node:fs';
const read=p=>fs.readFileSync(p,'utf8');
for(const p of ['admin/contests/index.html','admin/contests/moe.html','admin/contests/twelve.html','contests/index.html']){
 const html=read(p);assert.match(html,/contest-assets\//);assert.doesNotMatch(html,/https?:\/\/[^"']+\.js/);
 for(const m of html.matchAll(/(?:src|href)="(\/contest-assets\/[^"?]+)"/g))assert(fs.existsSync(m[1].slice(1)),`Missing asset ${m[1]}`);
}
const app=read('contest-app/src/App.svelte');assert.match(app,/components\/shirone\/Button.svelte/);assert.match(app,/components\/shirone\/Card.svelte/);assert.match(app,/X-Contest-CSRF/);assert.doesNotMatch(app,/\/api\/(?:vote_|moe_|twelve_)/);
assert.match(read('club-manager-react/src/tabs/ContestTab.jsx'),/e\.origin!==location\.origin/);assert.match(read('club-manager-react/src/tabs/ContestTab.jsx'),/e\.source!==frame\.current\?\.contentWindow/);
assert.match(read('column-react/src/main.jsx'),/NewContestActivities/);assert.match(read('backend/internal/httpapi/contests.go'),/VNFEST_CONTESTS_ENABLED/);
assert.match(read('contest-app/src/components/shirone/LICENSE.txt'),/MIT License/);
assert.match(read('contest-app/src/Layout.astro'),/\/js\/vnfest-logo\.js/);
assert.match(read('admin/club_manager.html'),/js\/vnfest-logo\.js/);
assert.match(read('contest-app/src/Participation.svelte'),/history\[push\?'pushState':'replaceState'\]/);
assert.match(read('contest-app/src/styles/refinement.css'),/data-contest-embedded/);
assert.match(read('contest-app/src/App.svelte'),/e\.source!==parent/);
assert.match(read('contest-app/src/App.svelte'),/\['light','dark'\]\.includes\(e\.data\.theme\)/);
console.log('Contest integration contract passed: 4 HTML entries, local hashed assets, isolated management frame, new API and Shirone components');
