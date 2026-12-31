# 0A-04 性能瓶颈假设清单（交付物 4）

- 任务：electron-multiscreen-perf / Stage 0A 批 1
- Electron 仓库：`web-electron-app-main` 分支 `master`，commit `401e9c2`（`401e9c2565b3d074b316b5e27131dc3a82804718`）
- Web 仓库（只读参考）：`mainPlatform` 分支 `tianjin`，commit `5c425aa74`
- 运行时：Electron 45.8.2 / Chromium 156.0.8078.159 / Node 24.24.0
- 日期：2026-12-30
- 修订：2026-12-31（0A-r1，按独立审查意见修订，逐条见文内「2026-12-31 修订」标记；已核实事实与行号未改写）
- 基点说明：Electron `master` 已前移至 `6e77902`（`electron-dev-url-env` 合并），本报告行号仍指 `401e9c2`，换算规则见 `electron-multiscreen-0b-plan.md` §3.7
- 证据：`docs/zcode-output/evidence/electron-multiscreen/0A/probe-navigation-events-45.8.2.log`（下称「探针日志」）

> 说明：H1–H8 是**假设**（【推断】），不是结论；「现有依据」列中带 `文件:行号` / 探针行号的为【已核实】，没有原始数据支撑的背景观察单独标注。本批不采集性能数据；采集方法见 `0A-05`、`0A-06`、`0A-07`。

## 1. 假设清单

| 编号 | 假设（【推断】） | 现有依据 | 判定方法（零改动优先） | 若成立 | 状态 |
| --- | --- | --- | --- | --- | --- |
| H1 | 多个 Renderer 同时整页加载，CPU 争抢（JS 解析执行、React 挂载、组态图初始化） | 【已核实】抢跑：主屏 `did-navigate-in-page` 后 1ms 内展开、全部副屏同 tick 创建并 `loadURL`（`index.js:1078` → `:1095-1117`；探针日志第 13–18 行）。【待核实】2026-12-25 关闭拓展屏后变快（方案调研记录，无日志/录屏原始数据，需现场复核） | 单屏对照（`iscs.ini` `multiScreen=false`）；采样脚本的 renderer 行 CPU 峰值（`0A-07`）；DevTools Performance 面板 Scripting 占比 | 阶段 1 | 未验证 |
| H2 | GPU 争抢或软件渲染回退 | 【已核实】`index.js:17-22` 注释描述过软件渲染导致切换卡顿，并设置了 `ignore-gpu-blocklist`（`:21`）与 `enable-gpu-rasterization`（`:22`） | WebGL renderer 字符串含 `SwiftShader` / `llvmpipe` / `Basic Render Driver` 即回退（片段见 `0A-05`）；非远程桌面复测；GPU 引擎占用（`0A-07` 修正版采样脚本；`GPU Engine` 计数器 `CookedValue` 为每引擎百分比，见 `zero-change-tools-check.md` T3） | 阶段 3 | 未验证 |
| H3 | 多个 Renderer 同时发起 HTTP/1.1 请求，可能共同竞争同一 Session 的主机连接池；是否出现明显 Stalled / Queueing 以 Network Timing 实测为准。冷缓存下同一批大资源可能被重复下载。（【2026-12-31 修订｜P1-6】原「HTTP/1.1 每主机 6 连接 × N 窗口」口径删除：N 个窗口共用一个连接池，不是 6×N 个独立池） | 【已核实】所有业务窗口共用 `defaultSession`、创建窗口未设 `partition`（`index.js:763` 注释、`:790-797`）；【已核实·外部记录】联调环境无 `Cache-Control`、仅 HTTP/1.1（2026-12-23 实测，见 `web-selective-refresh-plan.md` §3.1–3.2；现场需复核）；【已核实】副屏加载的是同一完整 URL（`index.js:1098`、`:1113`） | 冷/热 HAR 对比（`0A-06`）；`umi.*.js` 的 Stalled/Queueing；Size 列磁盘缓存占比；同一静态资源是否被多窗口各下载一次 | 阶段 3 | 未验证 |
| H4 | 固定成本 × N：每个副屏独立整页加载 SPA（`umi.js`、路由 chunk、初始化接口） | 【已核实】每个副屏都是 `createWindow` + `loadURL(targetUrl)`，加载同一完整业务 URL（`index.js:1098`、`:1108-1114`） | 单窗口与 N 窗口的总传输量、请求数对比（`0A-06` HAR、`0A-07` 轮次） | 阶段 3 | 未验证 |
| H5 | 后端：登录后初始化接口集中爆发、WebSocket × N、慢请求 | 未测（尚无现场数据） | Network 按等待时间排序；每窗口 WS 连接数；服务端慢请求日志（`0A-06` 第 4 步） | 阶段 3 | 未验证 |
| H6 | `backgroundThrottling:false` 使后台窗口保持全速渲染，稳态占用高 | 【已核实】`index.js:794-796` 注释与配置 | 稳态采样（启动结束 2 分钟后，`0A-07`） | 阶段 3，须 A/B（V1.2 §七） | 未验证 |
| H7 | Electron 侧确定性缺陷造成额外加载或清理 | 【已核实】错误页上注入脚本 `ok=false`（探针日志第 50–52 行）、`^https?` 守卫拦不住（`index.js:839-842`）、清共享 localStorage + reload（`index.js:922-930`）；`0A-02` 2.2/2.3 | 现场是否出现过 `[localStorage] 已清理本地存储，刷新页面重试` 日志；启动时网络是否晚于应用就绪（现场问题 5）。注意 T1：该主进程日志不能用 `--log-file` 获取，需按 `0A-07` 第 5.2 节方式或批 2 日志 | 0B | 未验证 |
| H8 | 观测偏差：DevTools 拖慢渲染、远程桌面改变 GPU 路径 | 【已核实】`index.js:814-815` 注释：开着 DevTools 会显著拖慢组态图渲染与资源加载；【待核实】2026-12-25 的测量在远程桌面内（方案调研记录） | 计时轮不开 DevTools；非远程桌面复测（`0A-07` 测量条件） | 采集规范 | 未验证 |

## 2. 假设与验证手段的对应关系

| 采集手段 | 覆盖假设 | 所在文档 |
| --- | --- | --- |
| 单屏对照（`multiScreen=false`，热缓存） | H1、H4 | `0A-07` 轮次 3 |
| 冷/热缓存对比 + 录屏计时 | H1、H3、H4、H8 | `0A-07` 轮次 1、2 |
| CPU/内存/GPU 采样（修正版脚本） | H1、H2、H6 | `0A-05` 第 6 节、`0A-07` 第 5.4 节 |
| DevTools Network + HAR（冷/热、单独一轮不计时） | H3、H4、H5 | `0A-06` |
| DevTools Console WebGL renderer 片段 | H2 | `0A-05` 第 3.1 节 |
| 现有日志/批 2 `[ScreenPerf]` 日志 | H7、H1、H4 | `0A-05` 第 5 节、`zero-change-tools-check.md` T1 |
| 服务端日志（如现场可获取） | H5 | `0A-06` 第 4 步 |

## 3. 判定原则

- 所有数字只来自现场机（非远程桌面）；远程桌面仅可用于功能核对，不得用于计时（H8；方案 R3）。
- 计时轮不开 DevTools；带 DevTools/HAR 的一轮单独标记「带工具」，不计入基线（`0A-06`）。
- 冷缓存与热缓存分别记录，不混合比较（V1.2 §6.1）。
- 初步验收目标引用 V1.2 §6.3（主屏业务可见时间建议不超过基线 10%、最后副屏业务可见时间原则上不超过基线 130%、主屏不得持续无响应、CPU/GPU/内存峰值不得明显恶化、连续登录/登出 10 次无重复或残留窗口、单副屏失败不阻塞其他、切换组态图与切回副屏响应不明显变差、无 Renderer 崩溃/错误页展开/共享存储被意外清理）；最终阈值结合原始基线与业务要求确认（V1.2 §6.3）。
- 任何 GPU 参数、`backgroundThrottling`、全屏顺序的改动必须经 A/B 数据支持（V1.2 §七）；本批不做结论。

## 4. 未解决问题

- 现场「慢」的具体阶段（启动到登录页 / 登录后到组态图 / 切换组态图）未确认（现场问题 4）。
- 现场安装包版本与 Electron 版本、显示器数量/分辨率、GPU/驱动、是否虚拟机未知（现场问题 1–2）。
- 联调环境的缓存响应头结论来自 2026-12-23，现场需复核（`0A-06` 第 5 节）。
- 瓶颈构成的定量结论必须等待 `0A-07` 的基线数据；本报告不预设阶段 1–3 的优化方案。
