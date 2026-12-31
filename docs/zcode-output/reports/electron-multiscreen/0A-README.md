# electron-multiscreen-perf — Stage 0A 只读核查报告（README）

- 任务：electron-multiscreen-perf（Stage 0A：只读核查与原始性能基线准备）
- 批次：批 1（纯文档，零业务代码改动）
- Electron 仓库：`web-electron-app-main` 分支 `master`，commit `401e9c2`（`401e9c2565b3d074b316b5e27131dc3a82804718`，与 `origin/master` 同步）；本批任务分支 `feat/electron-multiscreen-perf`
- Web 仓库（只读参考）：`mainPlatform` 分支 `tianjin`，commit `5c425aa74`（本任务零改动）
- 运行时：Electron 45.8.2 / Chromium 156.0.8078.159 / Node 24.24.0（探针 `process.versions`；见 `evidence/electron-multiscreen/0A/electron-versions.txt`）
- 日期：2026-12-30
- 修订：2026-12-31（0A-r1，按独立审查意见修订，逐条见文内「2026-12-31 修订」标记；§3.2 类已核实事实与行号未改写）
- 基点说明：Electron `master` 已前移至 `6e77902`（`electron-dev-url-env` 合并，`index.js` 1230→1289 行），本批报告行号仍指 `401e9c2`，换算规则见 `electron-multiscreen-0b-plan.md` §3.7
- 依据文档：`Electron多屏页面加载性能诊断与优化方案_V1.2.md`（下称 V1.2；当前授权与交付要求见其 §九）
- 证据目录：`docs/zcode-output/evidence/electron-multiscreen/0A/`

## 文件清单

| 文件 | 对应 V1.2 §3.8 | 内容 |
| --- | --- | --- |
| `0A-README.md` | — | 本索引：分支与 SHAs、环境、文件清单、结论、未解决问题、后续建议 |
| `0A-01-call-chain.md` | 交付物 1 | 原始代码调用链审查报告 |
| `0A-02-p0-p1-checklist.md` | 交付物 2 | P0/P1 问题逐项核查表 |
| `0A-03-load-timing.md` | 交付物 3 | 原始加载时序图 |
| `0A-04-bottleneck-hypotheses.md` | 交付物 4 | 性能瓶颈假设清单（H1–H8） |
| `0A-05-gpu-cpu-memory-renderer-diagnosis.md` | 交付物 5 | GPU、CPU、内存和 Renderer 诊断方案（含批 2 `[ScreenPerf]` 日志设计） |
| `0A-06-http-cache-backend-diagnosis.md` | 交付物 6 | HTTP、缓存和后端诊断方案 |
| `0A-07-baseline-test-plan.md` | 交付物 7 | 原始性能基线测试方案（含现场零改动采集手册） |
| `0A-08-low-risk-fix-suggestions.md` | 交付物 8 | 后续低风险修复建议（F1–F10，只写建议不写代码） |

证据文件（`docs/zcode-output/evidence/electron-multiscreen/0A/`）：

| 文件 | 内容 |
| --- | --- |
| `probe-navigation-events-45.8.2.log` | 导航事件探针日志（64 行，2026-12-30 采集） |
| `probe-navigation-events.js` | 探针源码 |
| `git-state.txt` | 两仓库 `git fetch` / `git status` / `git log` 输出 |
| `electron-versions.txt` | Electron / Chromium / Node 版本与宿主机信息 |
| `zero-change-tools-check.md` | 方案 §4.4 零改动工具验证结论（T1–T4） |
| `web-evidence-2026-12-31.txt` | 0A-r1 新增（2026-12-31 修订）：Web 证据 blob 四基点核对表 + 关键行 `git show` 摘录（MAC 默认值、token 字段名、projectId 均脱敏） |

## 核心结论（摘要）

1. **主屏导航抢跑成立（P0）**：主屏登录成功是 SPA 同文档导航（`did-navigate-in-page`）；该事件触发 `expandOtherDisplays()` 后，在同一个 tick 内为其余每块屏各建一个窗口并加载同一业务 URL，此时主屏业务路由刚提交、组件未挂载，且主屏此后不会再有 `did-finish-load`。【已核实】`index.js:1078` → `index.js:1095-1117`；探针日志第 13–18 行（第 15 行 `did-navigate-in-page` 与第 16 行展开决策相隔 1ms，第 16 行至第 17 行同 tick）。**【2026-12-31 修订｜P0-1/P2-7】**口径补充：0B 不改展开时机（仍在 `did-navigate-in-page` 当 tick 展开，防抖与有上限的稳定等待属阶段 1，按 `electron-multiscreen-0b-plan.md` 实施）；1ms 间隔只证明事件先后，不是性能测量值。本条结论分级：①事件顺序——探针已验证；②展开调用关系——代码已验证；③资源竞争程度——未测（`0A-04` H1/H3/H4）；④主屏组件挂载时刻——未测（只能确定晚于导航事件）。
2. **V1.2 未写的 P0 链（启动时服务器不可达）**：加载失败时主进程 `getURL()` 仍是 http URL，`:839` 的 `^https?` 守卫拦不住，注入脚本在错误页上抛 `SecurityError`（`ok=false`），于是清空**共享** `defaultSession` 的 localStorage 并 `reload` 一次。触发条件是「应用启动时服务器不可达」。【已核实】`index.js:834`、`:839-842`、`:922-930`；探针日志第 30–39 行（失败页事件序列）、第 50–52 行（错误页上执行脚本 `ok=false`）。
3. **2.2「错误页误判为登录成功」原描述不成立、换形态成立（P1）**：失败页不触发 `did-navigate`，但 `did-finish-load` 照常触发；`bindNavigation` 的主窗口兜底会在错误页上执行 `expandOtherDisplays(<失败的业务 URL>)`。【已核实】`index.js:1082-1090`；探针日志第 53–63 行（第 60 行 `APP-DECISION(fallback)`）。
4. **2.5「监听晚于 `loadURL`」顺序成立但当前无触发条件（P2）**：`loadURL`（`:812`）早于 `:940`、`:943`、`:1077-1082` 的监听注册，但处在同一同步段，后注册的监听均能收到事件。【已核实】`index.js:812`、`:940`、`:943`、`:1077-1082`；探针日志第 3–12 行（第 10 行 `late-same-tick did-finish-load listener FIRED`）、第 17 行（同 tick `did-navigate-in-page`）。
5. **其余成立项**：2.3 清共享存储与 reload 冲突（P0，`index.js:922-930`、重试计数按窗口 `index.js:832`）；2.4 每次导航同步读盘（P1，`index.js:191-223`、`index.js:257-285`、`index.js:67-100`、`index.js:129-132`）；2.6 显示器快照（P1，`index.js:996`、`:998`、`:1101-1103`）；`mac == null` 值不一致（Cookie 写 `''`、localStorage 存 `"null"`，`index.js:852`、`:866`、`:884-885`）；`Ctrl+Shift+Delete` 刷新所有窗口未排除打印预览窗口（`index.js:1204-1206`）；`onNavigated` 不判 `isMainFrame`（潜在缺陷，`index.js:1062`、`:1077-1078`）。
6. **不成立 / 现状不存在 / 不做**：登录后多次跳转与中间路由不成立（`login/index.tsx:344`、`:396`，`mainUrl` 固定 `:110`、`:119`）；队列回调迟到当前不存在（现在没有异步队列）；Cookie 预写入不做（Web 端无消费者，8 处读取全部读 localStorage）。
7. **零改动工具验证（§4.4）**：T1 `--enable-logging=file --log-file` **不能**捕获主进程 `console.log`（只捕获渲染进程 `INFO:CONSOLE`）；T2 `window.open('chrome://gpu')` **不可用**（Chromium 拦截）；T3 附录 A 采样脚本可用但 GPU 计数器集选择有缺陷且 GPU 采集约 1.5s/次（修正版见 `0A-07`）；T4 未执行（可选，需用户确认）。详见 `zero-change-tools-check.md`。
8. **本批零代码改动**：无 `index.js` / `preload.js` / `iscs.ini` / `package.json` / `package-lock.json` 变更，无加载调度调整；`node --check index.js` 通过。

## 环境与测试条件

- 仓库状态：两仓库 fetch/status/log 见 `git-state.txt`；Electron 基点 `master@401e9c2`（与 `origin/master` 同 SHA）；Web 参考 `tianjin@5c425aa74`（只读）。
- 运行时：Electron 45.8.2 / Chromium 156.0.8078.159 / Node 24.24.0（内嵌）/ V8 15.6.75.113-electron（本机 `process.versions`）。
- 本机验证环境：Windows 10.0.19045 x64、4 逻辑核；探针全部用临时 `--user-data-dir`，仓库外运行，未访问任何现场/联调后端。
- 现场环境（产品/构建/操作系统/显示器/GPU）未知，见下方待确认问题。

## 未解决问题（现场待确认问题清单）

1. 现场安装包版本是否为 1.1.0（Electron 45.8.2）；测量机是否直连显示器。
2. 显示器数量与分辨率、显卡型号与驱动、是否虚拟机。
3. 每块副屏是否必须显示同一张组态图、是否需要独立操作。
4. 「慢」发生在哪个阶段：启动到登录页、登录后到组态图、还是切换组态图时。
5. 启动时网络是否晚于应用就绪（对应 `0A-04` H7）。
6. 401 跳转目标与 Electron 登录路径是否一致（`0A-06` 第 5 节；`request.js:38-50` 与 `/web/metro/login` 的对比尚未核对）。
7. 现场版本若仍是 39.x 安装包，`0A-02` 中依赖探针的两条（同文档导航事件、失败页行为）须在现场版本复测（方案 R2）。
8. 现场 GPU 环境是否触发 Chromium 黑名单/软件渲染回退（`0A-04` H2、`0A-05`）。
9. 现场应使用哪个进程名做采样（默认 `Tianjin Metro`，`package.json:22`；本机仅验证 `electron`）。
10. **【2026-12-31 修订｜P2-7】**探针 G（登录 URL + 安全端口连接拒绝）未执行：现有探针已覆盖不安全端口（情况 A，`-312 ERR_UNSAFE_PORT`）、DNS 失败（情况 D，`-105`）与业务 URL 连接拒绝（情况 F，`-102`），「登录 URL + 连接拒绝」组合尚未覆盖，待补。
11. **【2026-12-31 修订｜P1-4】**T0 精确值待批 2 `[ScreenPerf]` 日志：零改动录屏只能记录 `T_login_click`（点击登录的帧），与 T0（登录成功、开始离开登录页）不可混用（见 `0A-03` §1、`0A-07` §6）。

## 后续建议

- **批 2 `[ScreenPerf]` 诊断日志**：设计见 `0A-05` 第 5 节（纯日志、不改调度），需批 1 审查通过并经用户单独批准后实施。
- **web-selective-refresh 批 3（C6–C8）**：按方案 Q2，排在 0B 之前实施（缓存/刷新项，多屏串行开窗扩展已作废）。
- **Stage 0B（F1–F10）**：建议清单见 `0A-08`；验收口径引用 V1.2 §四 Stage 0B 验收。**【2026-12-31 修订｜P0-1】按 `electron-multiscreen-0b-plan.md` 分批实施（前置 B1 = 原 web-selective-refresh 批 3；代码批 B2/B3），不再以批 2 现场数据为前置**；开工仍需用户单独批准（V1.2 §九），0B 合并 master 前另需对 0A-r1（本修订版）的独立复审无「必须修订」项（0B 方案 Q6）。
- **阶段 1–3**：准入条件见方案 §11；不得在数据到位前调整 `backgroundThrottling`、全屏顺序或 GPU 启动参数（V1.2 §七）。
- **T4 端到端复现**：如需执行（会拉起全屏主窗口约 10 秒），须先经用户确认，并使用隔离的临时 `--user-data-dir`。
- **推送**：本批仅提交到本地任务分支；push 到 GitHub 前需单独确认（方案 R6 / Q3）。

## Web 证据 blob 核对表【2026-12-31 修订｜三-2】

0A 报告引用的 Web 文件（路径相对 `mainPlatform/`），在 `5c425aa74`（0A 调研基点）、`5988b4eae`（实施时 HEAD，见 `git-state.txt`）、`b8f37cf44` 与 `2a641233b`（执行当日 `tianjin` HEAD，= `origin/tianjin`，2026-12-31 按 `git rev-parse <sha>:mainPlatform/<文件>` 重新核对）四个基点上的 blob。**所引语句的内容在四个基点上全部未变**；三个文件因别处的改动产生行号漂移：

| 文件 | blob @5c425aa74 = @5988b4eae | blob @2a641233b | 所引语句行号变化 |
| --- | --- | --- | --- |
| `src/pages/metro/login/index.tsx` | `5624a90a69` | `33fa3c9b08` | 2a641233b 删除了原 `:221` 的一行日志 → `:283`→`:282`、`:344`→`:343`、`:396`→`:395`；`:110`、`:119` 不变 |
| `src/pages/metro/main/HtmlWrapper.tsx` | `6a6b5be8cf` | 同 | 无 |
| `src/utils/request.js` | `f46e8a7101` | `f3f715b8de` | 2a641233b 改了错误处理 → `:50`→`:55`、`:76`→`:82`、`:88-107`→`:94-113` |
| `config/route/screen.js` | `8c1a6448a7` | 同 | 无 |
| `public/main2.html` | `f157623e6b` | 同 | 无 |
| `src/models/base.js` | `ecff8d30d6` | 同 | 无 |
| `src/components/layout/HubLayout/hooks/useOnlineTimer.js` | `7ff00b8641` | 同 | 无 |
| `src/components/layout/HubLayout/components/LockScreen.jsx` | `423dba8086` | `b7162002f7`（自 b8f37cf44 起，lock-screen-error-mapping，+5/−2） | `:114`→`:115` |

关键行 `git show` 摘录（含脱敏说明）见证据文件 `evidence/electron-multiscreen/0A/web-evidence-2026-12-31.txt`。`tianjin` 后续继续前移时按同一方法在对应基点重核即可；报告正文引用一律以 `5c425aa74` 行号为准并注明。

## 脱敏与证据说明

- 报告不写 Cookie、Token、MAC 值；URL 查询串统一写成 `?projectId=<已脱敏>`。
- 证据文件 `probe-navigation-events-45.8.2.log` 为探针原样副本，其 URL 指向本机回环测试服务器（`127.0.0.1` / `no-such-host.invalid`），查询串为测试占位符（`abc`），不含现场数据。
- 全部【已核实】结论均带 `文件:行号` 或探针日志行号；推断内容以【推断】标注。
