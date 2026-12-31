# 0A-02 P0/P1 问题逐项核查表（交付物 2）

- 任务：electron-multiscreen-perf / Stage 0A 批 1
- Electron 仓库：`web-electron-app-main` 分支 `master`，commit `401e9c2`（`401e9c2565b3d074b316b5e27131dc3a82804718`）
- Web 仓库（只读参考）：`mainPlatform` 分支 `tianjin`，commit `5c425aa74`
- 运行时：Electron 45.8.2 / Chromium 156.0.8078.159 / Node 24.24.0
- 日期：2026-12-30
- 修订：2026-12-31（0A-r1，按独立审查意见修订，逐条见文内「2026-12-31 修订」标记；已核实事实与行号未改写）
- 基点说明：Electron `master` 已前移至 `6e77902`（`electron-dev-url-env` 合并），本报告行号仍指 `401e9c2`，换算规则见 `electron-multiscreen-0b-plan.md` §3.7
- 证据：`docs/zcode-output/evidence/electron-multiscreen/0A/probe-navigation-events-45.8.2.log`（下称「探针日志」，64 行）

> 本表逐条对应 V1.2 §二 与方案 §3.4，判定与证据不改写。每条结论标注【已核实】（带 `文件:行号` 或探针行号）或【推断】。探针测试见 `zero-change-tools-check.md` T1–T3 与 `probe-navigation-events.js`。

## 1. 判定口径

- **P0**：已确认的确定性缺陷，直接影响多屏加载正确性或共享状态。
- **P1**：已确认的性能/一致性问题，或换形态后成立的缺陷。
- **P2**：顺序问题，当前无触发条件。
- **不成立 / 当前不存在 / 不做**：明确排除的条目，保留记录避免重复排查。
- 归属：0B = 确定性修复批次（`0A-08` 的 F 编号）；阶段 1 = 主屏优先与副屏队列；不做 = 不纳入本任务。

## 2. 逐项核查主表（与方案 §3.4 一致）

| V1.2 条目 | 判定 | 依据（文件:行号 / 探针行号） | 建议归属 |
| --- | --- | --- | --- |
| 2.1 主屏导航抢跑 | 成立，P0 | `index.js:1078` → `index.js:1095-1117`；探针日志第 13–18 行（第 15 行 `did-navigate-in-page`，第 16 行展开决策，第 17 行同 tick 后注册监听；第 15→16 行的 1ms 只是事件先后证据、不是性能数据【2026-12-31 修订｜P2-7】） | 阶段 1 |
| 登录后多次跳转 / 中间路由 | 不成立 | `history.replace(mainUrl)` 只跳一次（`login/index.tsx:344`、`:396`），`mainUrl` 固定为 `/screen/index/metroMain/<projectId>`（`login/index.tsx:110`、`:119`）；`HtmlWrapper.tsx` 无再跳转 | — |
| 2.2 错误页误判为登录成功 | 原描述不成立，换形态成立，P1 | `onNavigated`（`index.js:1062-1076`）与兜底（`index.js:1082-1090`）只比 pathname；失败页不触发 `did-navigate` 但兜底会在错误页上执行（探针日志第 30–39、53–63 行，第 60 行 `APP-DECISION(fallback)`） | 0B（F5） |
| 2.3 清共享存储与 reload 冲突 | 成立，P0 | `index.js:922-930`；重试计数按窗口（`index.js:832`），N 个窗口可各清一次；`index.js:927` 未判窗口是否销毁（抛错会被 `index.js:929` 的 `.catch` 记为「清理失败」，不崩溃） | 0B（F1、F2） |
| 2.4 每次导航同步读盘 | 成立，P1 | `getStationIds`（`index.js:193`、`:198`、`:199`）无缓存，且每次打一行日志（`index.js:217`）；注入绑两个事件（`index.js:940`、`:943`），每次都重写 3 个 Cookie（`index.js:862-874`）；`getScreenConfig` 启动读两次（`index.js:995`、`:1183`）；`getAppConfig` 每次调用都读（`index.js:75-81`）；`getMacAddress` 成功缓存、失败不缓存（`index.js:131-132`） | 0B（F4、F9） |
| 2.5 监听晚于 loadURL | 顺序成立，当前无触发条件，P2 | `index.js:812` 早于 `index.js:940`、`:943`、`:1077-1082`，但同处一个同步段（探针日志第 3–12 行，第 10 行同 tick `did-finish-load` 后注册监听触发；第 17 行同 tick `did-navigate-in-page` 后注册监听触发）。`did-fail-load`（`index.js:819`）不判主框架、不排除 -3，仅影响日志 | 0B（F7、F8） |
| 2.6 显示器快照 | 成立，P1 | `index.js:996`、`:998`、`:1101-1103`；无显示器事件监听 | 0B（F6） |
| 2.6 队列回调迟到 | 当前不存在 | 现在没有异步队列；`generation`/取消是阶段 1 的设计要求（`index.js:1095-1118` 全部同步执行） | 阶段 1 |
| `mac == null` 值一致性 | 成立 | Cookie 写 `''`（`index.js:866`）；localStorage 经 `setItem` 存成字符串 `"null"`（`index.js:852`、`:884-885`）。Web 端 `login/index.tsx:283`、`LockScreen.jsx:114` 用 `\|\| 默认值`，`"null"` 是真值 | 0B（F3） |
| §4 Cookie 预写入 | 无消费者，不做 | Web 端读 `mac`/`stationId` 的 8 处全部读 localStorage（`models/base.js:30,63,117`、`UserDropdown.jsx:109`、`systemManage/index.jsx:46`、`alarmPermission.js:125`、`AlarmPanel.jsx:316,651`、登录页与锁屏）；`document.cookie` 无相关读取；登录页在提交时才读（`login/index.tsx:283`） | 不做 |
| §八.6 / §八.8 打印预览与刷新 | 部分成立 | `Ctrl+Shift+Delete` 刷新所有窗口，未排除预览窗口（`index.js:1204-1206`）；`Ctrl+Shift+R` 只注册在业务窗口（`index.js:962-971`），不影响预览窗口 | 0B（F10） |
| 补充：`onNavigated` 不判 `isMainFrame` | 潜在缺陷 | `did-navigate-in-page` 对子框架也触发（签名第 3 个参数为 `isMainFrame`，探针日志第 15 行可见该参数为 `true`）。展开前主屏无 iframe，当前无触发条件；阶段 1 延后展开后必须以主框架 `getURL()` 为准 | 0B（F5） |

## 3. P0 项展开

### 3.1 P0：主屏导航抢跑（2.1）

- **调用链**：主屏登录成功后 `history.replace('/screen/index/metroMain/<projectId>')`（`login/index.tsx:344`、`:396`）→ 主进程收到 `did-navigate-in-page`（`index.js:1078`）→ `onNavigated` 判定 `isPrimary` 且 pathname 非登录页（`index.js:1071-1075`）→ `expandOtherDisplays(navUrl)`（`index.js:1095`）→ 置 `expanded=true`（`:1097`）→ 遍历 `allDisplays` 为每块副屏 `createWindow` + `loadURL(targetUrl)`（`:1101-1114`）【已核实】。
- **事件实测**：同文档导航只触发 `did-start-navigation(isSameDocument=true)` 与 `did-navigate-in-page`，没有 `did-navigate`、`dom-ready`、`did-finish-load`；`getURL()` 在回调里已是新 URL（探针日志第 13–18 行，第 14–15 行）【已核实】。
- **抢跑的时间间隔**：`did-navigate-in-page`（第 15 行，+671ms）→ 展开决策（第 16 行，+672ms，1ms 后）→ 同 tick 后注册监听也触发（第 17 行，+672ms）→ `did-stop-loading`（第 18 行，+672ms）。全部副屏在同一个 tick 内启动整页加载【已核实】探针日志第 15–18 行 + `index.js:1101-1117`。**【2026-12-31 修订｜P2-7】**上述 1ms 与同 tick 判定只证明事件先后与归属，不构成性能测量；抢跑对主屏渲染/网络的实际挤占程度未测（`0A-04` H1/H3/H4、`0A-07` 现场采集），结论分级见 `0A-03` §2.2。
- **后果**：此时主屏业务路由刚提交、SPA 组件尚未挂载，副屏已开始加载同一 URL 的完整 SPA 资源；主屏此后不再有 `did-finish-load`（探针日志第 13–18 行无该事件）【已核实】。资源争抢的量化比例属 `0A-04` H1/H3/H4 的待测项【推断】。
- **`expanded` 提前锁定**：`expanded = true` 在 `expandOtherDisplays` 入口即置位（`index.js:1097`）；首次导航事件就会锁定，不会等待主屏业务就绪【已核实】`index.js:1096-1097`。

### 3.2 P0：清共享存储与 reload 冲突（2.3）

- **触发链（启动时服务器不可达）**：`loadURL` 失败 → `did-fail-provisional-load` → `did-fail-load` → `dom-ready` → `did-finish-load`（不触发 `did-navigate`）→ `injectClientData` 执行（`index.js:940`）→ `getURL()` 仍是 http URL（探针日志第 33、39 行），`^https?` 守卫（`index.js:839-842`）放行 → 错误页上执行注入脚本抛 `SecurityError`，返回 `ok=false`（探针日志第 51–52 行）→ `writeRetryCount < 1`（`index.js:922`）→ `session.defaultSession.clearStorageData({ storages: ['localstorage'] })`（`:924`）→ `console.log('[localStorage] 已清理本地存储，刷新页面重试（第 N 次）')`（`:926`）→ `win.webContents.reload()`（`:927`）【已核实】。由探针第 4 行表项（错误页上脚本 `ok=false`）与 `index.js:839-842` 推出该链（方案 §3.3）。
- **共享影响**：`session.defaultSession` 被所有窗口共用（`index.js:763`、`:992`）；单个窗口注入失败即清空整个 Session 的 localStorage【已核实】`index.js:924`。
- **重复清理**：`writeRetryCount` 是每个窗口的闭包变量（`index.js:832`），N 个窗口各自可触发 1 次清理 + reload（最多 N 次）【已核实】`index.js:832`、`:922-930` + `:1116`（每个副屏各有一份 `injectClientData`）【推断：多窗口同时失败时的叠加次数】。
- **窗口销毁保护**：`:927` 调用 `win.webContents.reload()` 前未判 `win.isDestroyed()`；若抛错会被 `:929` 的 `.catch` 记日志，不崩溃【已核实】`index.js:927-929`。
- **与队列冲突**：当前没有副屏队列，暂无「reload 与队列完成判断冲突」的触发条件；阶段 1 引入队列后需纳入导航任务状态管理（V1.2 §2.3）【已核实】代码现状 + 【推断】未来阶段要求。
- **【2026-12-31 修订｜P0-3】分情况（A/B）与 Cookie 兜底不成立**：重试分支的本意是恢复「leveldb 损坏 / 被锁导致 `SecurityError`」，分两种情况——**情况 A（错误页）**：注入脚本在 `chrome-error://` 页抛 `SecurityError`（`ok=false`，探针第 51–52 行），同脚本内的 `document.cookie` 回填同样抛错被吞；「清理后重试」对网络不可达的错误页只是无谓地清共享 localStorage + reload。**情况 B（业务源上 localStorage 不可用）**：Cookie 回填在 localStorage 不可用时同样无效，且 Web 端读 `mac`/`stationId` 全部走 localStorage、无 `document.cookie` 消费者（见 §2 Cookie 行），Cookie 兜底不成立。结论修正：`0A-08` F2 撤回「依赖已有的 Cookie 兜底」；0B 先做收窄（F1 切断情况 A 触发、reload 前判窗口有效、清共享存储进程级只做一次），情况 B 的恢复分支（`index.js:922-930`）是否删除待现场问题 5。

## 4. P1 / P2 与其它项展开

### 4.1 P1：错误页误判为登录成功（2.2，换形态）

- **原描述（`did-navigate` 识别错误页为业务页）不成立**：失败页不触发 `did-navigate`（探针日志第 30–39 行仅 `did-fail-provisional-load`/`did-fail-load`/`dom-ready`/`did-finish-load`/`did-stop-loading`）【已核实】。
- **换形态成立**：主窗口 `did-finish-load` 兜底（`index.js:1082-1090`）只取 `getURL()` 的 pathname 与 `loginPath` 比较；失败页 `getURL()` 保持目标 URL（探针日志第 33、39、56、63 行），于是非登录 URL 的失败页会被判定为已进入业务页并执行 `expandOtherDisplays(<失败的业务 URL>)`。探针日志第 53–63 行直接复现：业务 URL 连接被拒（第 56–57 行 `-102 ERR_CONNECTION_REFUSED`）后第 59 行 `did-finish-load`，第 60 行 `APP-DECISION(fallback): expandOtherDisplays(...)`【已核实】。
- **判定缺陷**：`onNavigated`（`index.js:1062-1076`）与兜底（`:1082-1090`）只比 pathname，不校验协议/origin/是否可解析/错误页；`onNavigated` 也不判 `isMainFrame`（`:1062`、`:1077-1078`）【已核实】。
- **触发条件**：主窗口首次加载（或刷新）即处于「非登录 URL 的失败页」时（启动时服务器/网络不可达、业务 URL 加载失败）；若主屏先成功加载登录页再登录，兜底要等 `did-finish-load` 才触发，同文档登录只走 `did-navigate-in-page` 不经过该兜底（探针日志第 13–18 行）【已核实】。

### 4.2 P1：每次导航同步读盘（2.4）

- `getStationIds()` 每次调用执行 `fs.existsSync`（`index.js:193`）、`fs.readFileSync`（`:198`）、`parseIni`（`:199`），并每次打一行日志（`:217`）；`injectClientData()` 每次调用都调用它（`:845`），而注入绑定在 `did-finish-load`（`:940`）与 `did-navigate-in-page`（`:943`）两个事件上【已核实】。
- 每次注入都通过 `session.defaultSession.cookies.set` 重写 3 个 Cookie（`index.js:862-874`），不比对旧值【已核实】。
- `getScreenConfig()` 启动期读两次：`index.js:995` 与 `index.js:1183`；每次 `existsSync` + `readFileSync` + `parseIni`（`:268-270`）【已核实】。
- `getAppConfig()` 每次调用都读盘（`index.js:75-81`）：至少 `index.js:770`（`createWindow` 未传 `url` 时）、`index.js:997`、`index.js:1098` 等路径会调用【已核实】。
- `getMacAddress()` 成功缓存（`:129`、`:132`、`:162`），失败返回 `null` 不缓存（`:131-132`、`:177-178`、`:180-181`）【已核实】。
- 影响：多窗口 × 多次 `did-navigate-in-page` 时，主进程同步 I/O 与日志输出叠加；具体耗时占比归入 `0A-04` H1 的采集【推断】。

### 4.3 P1：显示器快照（2.6）

- `allDisplays = screen.getAllDisplays()`（`index.js:996`）与 `primaryDisplay = screen.getPrimaryDisplay()`（`index.js:998`）只在 `createWindowOnScreen()` 启动时取一次【已核实】。
- `expandOtherDisplays()` 的循环直接复用这两个快照（`index.js:1101-1103`），副屏创建参数 `cfg` 也来自启动时的 `getScreenConfig()`（`index.js:995`、`:1108-1112`）【已核实】。
- 代码中无 `display-added` / `display-removed` 监听；也没有副屏窗口 `closed` 后修正 `expanded` 的处理【已核实】。
- 后果：运行期间显示器变化后再次登录可能使用过期列表/主屏 id 创建错误窗口或重复创建【推断】。

### 4.4 `mac == null` 值一致性

- Cookie 写入：`String(value == null ? '' : value)` → `mac == null` 写 `''`（`index.js:866`）【已核实】。
- localStorage 写入：payload 中 `mac` 原值为 `null`（`index.js:852`），注入脚本用 `String(v)` 比较/写入（`index.js:884-885`），`String(null)` 为 `"null"`，最终 localStorage 存字符串 `"null"`【已核实】。
- Web 端：`login/index.tsx:283`、`LockScreen.jsx:114` 使用 `|| 默认值`，`"null"` 为真值，不会被默认值覆盖【已核实】。

### 4.5 P2：监听晚于 `loadURL`（2.5）

- 顺序：`win.loadURL(loadUrl)`（`index.js:812`）早于 `did-finish-load`（`:940`）、`did-navigate-in-page`（`:943`）、导航监听（`:1077-1078`）与兜底（`:1082-1090`）【已核实】。
- 当前无触发条件：全部注册都在同一次同步执行中完成，后注册的监听能收到随后的事件（探针日志第 3–12 行第 10 行、第 17 行）【已核实】。
- `did-fail-load` 监听（`index.js:819-821`）不检查 `isMainFrame`、不排除 `ERR_ABORTED(-3)`，当前只影响日志输出；对照打印预览窗口的 `did-fail-load` 已做 `isMainFrame && errorCode !== -3`（`index.js:654-658`）【已核实】。
- **【2026-12-31 修订｜三-1】loadURL Promise**：Electron 对 `loadURL` 返回的 Promise 已附 noop rejection handler（`electron.d.ts:6328`），`:812` 未显式消费其 rejection **不构成额外缺陷**（不计入 P2 的问题清单）；阶段 1 的 `loadWindowPage` 须显式处理加载结果（F8/`settle()` 设计输入，见 `electron-multiscreen-0b-plan.md`）。

### 4.6 打印预览与全局刷新（§八.6 / 八.8）

- 全局快捷键 `CommandOrControl+Shift+Delete`（`index.js:1199-1209`）清缓存后遍历 `BrowserWindow.getAllWindows()` 逐个 `window.webContents.reload()`（`:1204-1206`），未排除打印预览窗口，也未判 `isDestroyed()`【已核实】。
- `Ctrl+Shift+R` 注册在业务窗口的 `before-input-event`（`index.js:962-971`），打印预览窗口没有该监听【已核实】。
- 预览窗口通过 `createPrintPreviewWindow()` 创建（`index.js:551-679`，无 preload、`parent: sourceWin`），没有窗口类型标记可被全局刷新区分【已核实】`index.js:573-590`。

### 4.7 补充：`onNavigated` 不判 `isMainFrame`

- `did-navigate` 与 `did-navigate-in-page` 的处理函数都是 `onNavigated`（`index.js:1062-1078`），未使用事件签名中的 `isMainFrame` 参数【已核实】；探针日志第 15 行可见 `did-navigate-in-page` 的第 3 个参数（`isMainFrame`）为 `true`。
- 展开前主屏没有 iframe，当前无子框架触发条件；阶段 1 延后展开后若主屏出现 iframe 导航，可能误触发登出/展开，须以主框架 `getURL()` 为准【已核实】代码现状 + 【推断】潜在触发。

## 5. 明确排除项

- **登录后多次跳转 / 中间路由**：不成立。`history.replace(mainUrl)` 只跳一次（`login/index.tsx:344`、`:396`），`mainUrl` 固定（`login/index.tsx:110`、`:119`），`HtmlWrapper.tsx` 无再跳转【已核实】。
- **队列回调迟到**：当前不存在（没有异步队列；`expandOtherDisplays` 全同步 `index.js:1095-1118`）；`generation`/取消是阶段 1 要求【已核实】。
- **Cookie 预写入**：不做（Web 端无消费者，全部读 localStorage；`document.cookie` 无相关读取；登录页提交时才读 `login/index.tsx:283`）【已核实】。
- **GPU 参数 / `backgroundThrottling` / 全屏顺序**：拿到实测数据前不动（V1.2 §七）【已核实】方案决策。

## 6. 汇总

- P0 成立：2 项（2.1、2.3）。
- P1 成立/换形态成立：3 项（2.2、2.4、2.6）+ 1 项一致性（`mac == null`）。
- P2 / 潜在：2 项（2.5、`onNavigated` 不判 `isMainFrame`）；另打印预览被全局刷新影响 1 项（部分成立）。
- 不成立/不存在/不做：3 项（多次跳转、队列回调迟到、Cookie 预写入）。
- 对应修复建议 F1–F10 见 `0A-08`；每项均需在 0B 单独批准后实施。
