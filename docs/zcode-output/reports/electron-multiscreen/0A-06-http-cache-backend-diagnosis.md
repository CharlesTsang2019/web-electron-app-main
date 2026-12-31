# 0A-06 HTTP、缓存和后端诊断方案（交付物 6）

- 任务：electron-multiscreen-perf / Stage 0A 批 1
- Electron 仓库：`web-electron-app-main` 分支 `master`，commit `401e9c2`（`401e9c2565b3d074b316b5e27131dc3a82804718`）
- Web 仓库（只读参考）：`mainPlatform` 分支 `tianjin`，commit `5c425aa74`
- 运行时：Electron 45.8.2 / Chromium 156.0.8078.159 / Node 24.24.0
- 日期：2026-12-30
- 修订：2026-12-31（0A-r1，按独立审查意见修订，逐条见文内「2026-12-31 修订」标记；已核实事实与行号未改写）
- 基点说明：Electron `master` 已前移至 `6e77902`（`electron-dev-url-env` 合并），本报告行号仍指 `401e9c2`，换算规则见 `electron-multiscreen-0b-plan.md` §3.7

> 本方案为零改动采集，需在现场执行（`0A-07` 的 M3）；单独一轮「带工具」的采集，**不计入计时**（方案 §4.2 D6）。

## 1. 原则

- 不能默认所有问题都来自 Electron 多窗口并发（V1.2 §3.5）；HTTP 缓存、连接池竞争、接口集中爆发、WebSocket 多连接、后端慢查询都要单独核对。
- 「多个 Renderer 共享 Session 或缓存，并不意味着共享页面实例，也不能保证所有资源请求都命中缓存」（V1.2 §3.5）。
- 采集时不开计时轮；DevTools 打开会拖慢渲染（`index.js:814-815`），因此带 DevTools 的数据只用于请求/缓存分析，不用于耗时比较。
- HAR 原始文件包含 Cookie 请求头、完整 URL 与响应头，**不得外发原始 HAR**；只提供脱敏后的摘要或截图（见第 4 节）。

## 2. 已知事实（【已核实】）

| 项 | 结论 | 依据 |
| --- | --- | --- |
| 主文档缓存失效参数 | `public/main2.html`（480 行、13,698 字节）未发现 `?v=`、`?t=`、`Date.now()` 类缓存失效参数 | 方案 §3.5；`tianjin@5c425aa74` |
| 组态图页缓存失效参数 | 未核（待现场或后续只读检查） | 方案 §3.7 第 5 节 |
| 联调环境缓存响应头 | 仅 `ETag` + `Last-Modified`、无 `Cache-Control`、HTTP/1.1（2026-12-23 实测） | 方案 §3.7；`web-selective-refresh-plan.md` §3.1–3.2；现场需复核 |
| 请求凭据 | `request.js:76` 为 `credentials:'include'`；`request.js:84-114` 从 localStorage 的 `projectCurrentUser`/`currentUser` 取登录令牌放请求头 | 方案 §3.2 要点 2、§3.5 |
| 401 跳转 | 整页跳转到 `/<platformNameTag>/user/login`（`request.js:38-50`）；与 Electron 登录路径 `/web/metro/login` 是否一致**未核**（`platformNameTag` 取自全局配置） | 方案 §3.5、§3.7 |
| 副屏加载 URL | 所有副屏加载同一完整业务 URL（`index.js:1098`、`:1108-1114`） | 【已核实】`index.js:1098`、`:1113` |
| 静态资源体积/请求数 | 未测（需要网络面板/HAR 数据） | 方案 §3.7 |

## 3. 零改动采集步骤（D6）

1. **开面板**：主窗口与任一副屏各开 F12 → Network；勾选 **Preserve log**、**不勾选 Disable cache**（保持正常缓存行为）；走一遍登录。
2. **冷/热各一次**：冷缓存与热缓存各采集一次（冷缓存可用全局 `CommandOrControl+Shift+Delete`，会清 HTTP 缓存、storage 与 Cookie，`index.js:355-393`、`:1199-1209`；热缓存为不清缓存的正常重启）；导出 HAR（脱敏后保存，**不外发原始 HAR**）。
3. **逐项查看（Network）**：
   - 汇总请求数与传输量（总大小 / transferred）；
   - Size 列 `(disk cache)` 占比；
   - 按 Time 排序前 10 是静态资源还是接口；
   - `umi.*.js` 的 Timing 中 `Stalled` / `Queueing`（**同一 Session 连接池争抢指征**【2026-12-31 修订｜P1-6】：所有窗口共用 `defaultSession`（`index.js:763` 注释、`:790-797` 无 `partition`），是同一连接池的争抢，不是按窗口相乘）；
   - 主文档是否出现两次加载；
   - WS 过滤下的连接数；
   - 同一静态资源是否被多个窗口各下载一次（对照主窗口与副屏两个面板/Preserve log）。
4. **后端**：
   - 接口按 Waiting（TTFB）排序；
   - 页面是否重复请求同一业务数据；
   - 服务端是否有慢请求日志（如现场可导出，按时间对齐 T0 前后）。
5. **缓存策略**：
   - 响应头检查 `Cache-Control` / `ETag` / `Last-Modified`（现场复核联调环境结论）；
   - URL 是否带随机时间戳或其它导致缓存失效的参数（`main2.html` 已核实没有；组态图页待查）。

## 4. HAR 脱敏规则

- 原始 HAR 含完整 URL（含查询串）、请求/响应头（含 Cookie 请求头、Set-Cookie 响应头）、可能的登录凭据。**只在本机保存原始 HAR，外发前必须脱敏**。
- 脱敏要求：
  - 删除所有请求/响应头中的 Cookie 类字段与认证类字段；
  - URL 查询串改写为 `?projectId=<已脱敏>` 或直接去掉查询串；
  - 不保留响应体中的业务数据；只保留 method、status、URL 路径、size、timing、缓存命中标记（如 `fromDiskCache`）与缓存响应头（`Cache-Control`/`ETag`/`Last-Modified`）；
  - 与报告一起外发的仅限脱敏后的摘要/截图，不外发原始 HAR。
- 报告引用 HAR 数据时同样遵守 R5：不写 Cookie、Token、MAC 值，查询串写 `?projectId=<已脱敏>`。

## 5. 判定口径与对应假设

| 观察 | 对应假设 | 说明 |
| --- | --- | --- |
| Size 列 `(disk cache)` 占比低、冷/热差异大 | H3（网络争抢/缓存失效） | 联调环境无 `Cache-Control`；现场复核 |
| `umi.*.js` 的 Stalled / Queueing 明显 | H3（同一 Session 连接池争抢【2026-12-31 修订｜P1-6】） | 对照单屏与多屏；是否明显以 Network Timing 实测为准 |
| 同一静态资源每个窗口各下载一次 | H3 / H4（固定成本 ×N） | 主窗口与副屏面板对照 |
| 主文档出现两次 | H3 / H7（清理重载/重试） | 结合 T1 主进程日志或批 2 日志 |
| 接口 Waiting（TTFB）集中于登录后 | H5（后端集中爆发/慢请求） | 对齐 T0 前后 |
| 每窗口多条 WS 连接 | H5（WebSocket ×N） | WS 过滤计数 |
| 页面重复请求同一业务数据 | H5 | 按接口 URL 去重统计 |
| 组态图页 URL 带时间戳参数 | H3（缓存失效） | 待查 |

## 6. 产出物（对应 M3）

- 主窗口与副屏的 Network 截图（汇总、按 Time 排序、`umi.*.js` Timing、WS 过滤）。
- 冷缓存与热缓存的两份 **脱敏后** HAR/摘要。
- 512 字以内的采集条件备注：采集时间、现场安装包版本、是否远程桌面、缓存状态、账号与数据量（不含个人信息）。

## 7. 未解决问题

- 现场响应头（`Cache-Control`/`ETag`/`Last-Modified`）与 HTTP 版本需复核（联调结论来自 2026-12-23）。
- 组态图页面是否带缓存失效参数尚未核对。
- 401 跳转目标（`request.js:38-50` 的 `platformNameTag`）与 Electron 登录路径 `/web/metro/login` 是否一致仍未核（现场问题 6）。
- 服务端慢请求日志是否可获取、WebSocket 后端并发上限未知。
- 后端指标仅靠客户端 Network 推断，若有服务端日志应一并对齐 T0。
