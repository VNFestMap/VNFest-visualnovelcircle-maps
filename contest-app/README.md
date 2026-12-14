# 新赛事应用

本目录实现萌战与十二器的新前端。使用 Astro + Svelte 5、固定版本 Shirone 原子组件与 HCT 配色；后端为 `/api/contests/v1/`。不依赖旧赛事 API。

## 构建

```powershell
npm.cmd ci --prefix contest-app
npm.cmd run build --prefix contest-app
npm.cmd run build --prefix club-manager-react
npm.cmd run column:build
node scripts/test-contests-contract.mjs
node scripts/test-vote-contests-shutdown-contract.mjs
```

构建同步四个 HTML 入口及带哈希资源至网站目录；不删除已有其他资源。

## 本地隔离预览

从 `backend` 目录执行：

```powershell
go run ./cmd/vnfest-contest-preview --root .. --port 18091
```

预览服务仅监听 `127.0.0.1`，使用独立 SQLite 数据库和合成数据。浏览器可访问 [管理预览](http://127.0.0.1:18091/admin/contests/index.html?club_id=1&country=china)。

## 接入与测试

- [接口定义](API.md)与[组件来源](SHIRONE.md)
- 正式接入前请备份数据库并核对 `backend/migrations/0024_contests.*.sql`。默认关闭赛事开关，按需设置 `VNFEST_CONTESTS_ENABLED`。
- 启动预览服务后运行 `python scripts/test-contests-static.py` 检查入口、重定向与静态资源。
- 运行 `npx electron scripts/test-contests-a11y-browser.cjs` 检查键盘操作与可访问性。
- 参赛名单每页显示 48 项，跨页保留选择。大规模赛事上线前请针对目标请求量独立压测。
