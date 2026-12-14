// 本地预览 reviews.html：mock 掉 auth 与审核数据，供视觉验证。
// node scripts/serve-reviews-preview.cjs  → http://127.0.0.1:8795/admin/reviews.html
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');

const root = path.resolve(__dirname, '..');
const PORT = Number(process.env.REVIEWS_PREVIEW_PORT || 8795);

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2'
};

const clubs = [
  { id: 101, name: '星页视觉小说同好会', school: '星页大学', type: 'school', country: 'china', province: '江苏', info: '778899001', submitter: 'QQ 998877', submitter_nickname: '夜航', applicant_role: 'manager', status: 'pending', submitted_at: '2026-12-08 21:14:00', created_at: '2021-09-15', remark: '我们每周五晚在图书馆三层做作品共读，欢迎对视觉小说感兴趣的伙伴加入。' },
  { id: 102, name: '蓝鲸联合读书会', school: '蓝鲸大学', type: 'region', country: 'china', province: '上海', info: 'discord.gg/bluewhale', submitter: '@lanjing', submitter_nickname: '蓝鲸', applicant_role: 'representative', status: 'pending', submitted_at: '2026-12-09 10:02:00' },
  { id: 103, name: '京都动画研究会', school: '京都大学', type: 'school', country: 'japan', prefecture: '京都府', info: 'kyoto-vn@example.jp', submitter: 'kyoto_vn', submitter_nickname: 'みなみ', applicant_role: 'member', status: 'pending', submitted_at: '2026-12-09 15:40:00' },
  { id: 104, name: '南方视觉小说联盟', school: '南方联合', type: 'region', country: 'overseas', province: '海外', info: 't.me/southvn', submitter: '@southvn', submitter_nickname: 'South', applicant_role: 'manager', status: 'approved', submitted_at: '2026-12-02 09:20:00' },
  { id: 105, name: '槲寄生学园祭', school: '', type: 'vnfest', country: 'china', province: '北京', info: 'group 123456', submitter: 'QQ 556677', submitter_nickname: '槲寄生', applicant_role: 'member', status: 'rejected', submitted_at: '2026-11-28 19:05:00' }
];

const events = [
  { id: 201, event: '冬季同好交流会', date: '2026-12-20', clubName: '星页视觉小说同好会', location: '线上 Discord', submitter: 'QQ 998877', description: '年度回顾与新年企划预告。', status: 'pending', submitted_at: '2026-12-09 20:10:00' },
  { id: 202, event: '视觉小说创作分享会', date: '2026-12-27', clubName: '蓝鲸联合读书会', location: '上海 · 静安', submitter: '@lanjing', status: 'pending', submitted_at: '2026-12-09 22:35:00' }
];

function json(res, body, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;

  // ---- mock API ----
  // 注意：submit.php?action=read 直接返回裸数组，不做 {ok,data} 包装
  if (p === '/api/auth.php') return json(res, { ok: true, logged_in: true, user: { id: 1, nickname: '管理员', username: 'admin', role: 'super_admin', is_super_admin: true } });
  if (p === '/api/submit.php' && url.searchParams.get('action') === 'read') return json(res, clubs);
  if (p === '/api/submit_event.php' && url.searchParams.get('action') === 'read') return json(res, events);
  if (p === '/api/submit_publication.php' && url.searchParams.get('action') === 'read') return json(res, []);
  if (p === '/api/submit_membership.php' && url.searchParams.get('action') === 'read') return json(res, []);
  if (p === '/api/submit_feedback.php' && url.searchParams.get('action') === 'read') return json(res, []);
  if (p === '/api/clubs.php') return json(res, { ok: true, data: [] });
  if (p === '/api/clubs_japan.php') return json(res, { ok: true, data: [] });
  if (p.startsWith('/api/')) return json(res, { ok: true, data: [], items: [], total: 0 });
  if (p.startsWith('/admin/api/')) return json(res, { ok: true, data: [] });

  // ---- 静态文件 ----
  let file = path.resolve(root, '.' + p);
  if (p === '/' || p === '/admin/' || p === '/admin') file = path.join(root, 'admin', 'reviews.html');
  if (!file.startsWith(root)) { res.writeHead(403).end(); return; }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404).end('404'); return; }
  res.setHeader('Content-Type', mime[path.extname(file).toLowerCase()] || 'application/octet-stream');
  res.setHeader('Cache-Control', 'no-store');
  res.end(fs.readFileSync(file));
});

server.listen(PORT, '127.0.0.1', () => {
  console.log('reviews preview: http://127.0.0.1:' + PORT + '/admin/reviews.html');
});
