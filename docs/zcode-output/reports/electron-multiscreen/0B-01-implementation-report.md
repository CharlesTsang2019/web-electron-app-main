# electron-multiscreen-0b — Stage 0B 实施报告（0B-01）

- 任务：electron-multiscreen-0b（Stage 0B：当前可实施的确定性修复 + 前置批 3）
- 依据：`mainPlatform/plans/electron-multiscreen-0b-plan.md`（已定稿，2026-12-31）、`Electron多屏页面加载性能诊断与优化方案_V1.2.md` §四 / §九
- 仓库 / 分支：`web-electron-app-main`，分支 `feat/electron-multiscreen-0b`
- 基点：`master@f1ec3a7`（B1 合并后的 master）
- 提交：
  - B2：`503a5cd`（0B 核心）+ `/review` P1 返工 `84e906d`（`did-start-navigation` 改读首参 details，仅 `index.js` +1/−1）
  - B3：本报告所在提交（提交信息见 0B 方案 §4.4；分支尖即该提交，SHA 回填见方案 §7 B3）
- 运行时（本机验证环境）：Electron 45.8.2 / Node v22.19.0 / Windows 10.0.19045 x64
- 日期：2026-12-31
- 证据目录：`docs/zcode-output/evidence/electron-multiscreen/0B/`（`unit-tests.txt`、`node-check.txt`、`e2e-1.log`、`git-state.txt`）

## 1. 结论摘要

- B2（0B 核心）与 B3（0B 收尾）改动全部完成；F1–F10 按方案落地（F2 按 Q5 收窄保留恢复路径，未删除）。
- 闸：G1–G5 全过；纯逻辑单测 U1–U19 共 19/19 通过；E2E-1 在 B3 上复跑通过（经用户同意，证明 F7 单显示器提前返回路径未漏 `startLoad`）。
- 手测 M-0B-1…7 尚未执行（默认在现场或用真实双屏，见 §6）；装包冒烟启动留给用户。
- 0B 合并 master 待三道闸：B3 `/review` 通过、ChatGPT 对 0A-r1 复审无「必须修订」（Q6）、用户确认。

## 2. 文件与提交

B2（基点 `master@f1ec3a7`，6 文件 +471/−82）：
`index.js`、`package.json`（`build.files` 加 `lib/**`、`scripts.test:unit`）、新增 `lib/nav-state.js`、`lib/client-data.js`、`test/nav-state.test.js`、`test/client-data.test.js`。

B3（基点 `84e906d`；本报告与证据同提交入库）：
| 文件 | 改动 |
| --- | --- |
| `index.js` | F7 监听注册后再加载、F4 接入 INI 缓存、F6 展开重读显示器、F9 Cookie 值不变不写、F10 全局刷新排除打印预览 |
| `lib/client-data.js` | F9 新增 `planCookieWrites` |
| `lib/ini-config.js`（新增） | F4 `parseIni`（自 `index.js` 迁入并导出）、`loadIniConfig`、`getIniStats` |
| `test/client-data.test.js` | 新增 U15（`planCookieWrites`） |
| `test/ini-config.test.js`（新增） | U16–U19 |
| `package.json` / `package-lock.json` | 版本 `1.1.1` → `1.1.2`（lock 仅第 3 / 9 行） |
| `README.md` | 「项目结构」新增 `lib/`、`test/` 两行 |
| `docs/zcode-output/reports/electron-multiscreen/0B-01-implementation-report.md`（新增） | 本报告 |
| `docs/zcode-output/evidence/electron-multiscreen/0B/`（新增） | `unit-tests.txt`、`node-check.txt`、`e2e-1.log`、`git-state.txt` |

`preload.js`、`iscs.ini` 在 0B（B2 + B3）中零改动。

## 3. 逐条改动

### B2（`503a5cd` + 返工 `84e906d`）

- **F1 + F8 主框架导航状态与错误页防护**：`lib/nav-state.js` 实现 `idle | loading | committed | failed` 状态机（`onStartNavigation` / `onDidNavigate` / `onFailLoad` / `isPageFailed` / `classifyUrl`）；`index.js` 新增 `navStates` WeakMap、`attachNavTracker`、`isMainFrameLoadFailed`（`did-start-navigation` 取首参 `details`，2026-12-31 返工 `84e906d` 修正），`did-fail-load` 按主框架/子框架与 `ERR_ABORTED(-3)` 分流日志；`injectClientData` 主进程闸 1（主框架加载失败跳过写入）与注入脚本首行 `location.protocol` 闸 2（非 http/https 返回 `skipped`，不清理存储、不刷新）；主窗口 `did-finish-load` 展开兜底先判失败状态。
- **F5 URL 判定收口**：删除 `loginPath`，统一 `classifyUrl(url, loginUrl)`（只比 pathname、同源判定）；`onNavigated` 仅认主框架；`did-navigate` 固定主框架、`did-navigate-in-page` 按 `isMainFrame === true`；主窗口展开兜底要求 `kind === 'business'`；`handleLogout` 改 `classifyUrl(cur, loginUrl).kind !== 'login'`；`expandOtherDisplays` 入口校验业务目标并删除 `|| getAppConfig()` 兜底；`injectClientData` 协议守卫并入 `classifyUrl(...).kind === 'invalid'`。
- **F2 收窄**：保留情况 B（业务源上 localStorage 真不可用）的恢复路径；进程级 `storageClearDone` 闩锁使 `clearStorageData({ storages: ['localstorage'] })` 整个运行期最多一次，之后窗口只刷新自己；`reload()` 前判 `win` 与 `webContents` 未销毁；warn 文案改为「Web 端不读取 Cookie，业务可能读到空 MAC」。
- **F3**：`buildClientPayload` 中 `mac == null` 统一写 `''`（不再经 `String()` 存成 `"null"`）。
- **测试**：`lib/nav-state.js` U1–U9、`lib/client-data.js` U10–U14，`package.json` 增 `"test:unit": "node --test"`（B2 已记录偏离：方案字面 `node --test test/` 在本机 Node 22.19.0 不可用）。

### B3（本提交）

- **F7 监听注册完再加载**：`createWindow(options)` 不再接收 `url`、不再发起加载（`index.js:868-876`，options 注释同步）；新增模块级 `startLoad(win, url)`（`index.js:174-179`，`prewarmEntry` 唯一调用点，预热结束判窗口与 `webContents` 有效后 `loadURL`）。调用点均在 `bindNavigation` 之后：`createWindowOnScreen` 多屏路径 `bindNavigation(win, true)` 后 `startLoad(win, loginUrl)`（`index.js:1230-1231`）；单显示器 / 未开分屏提前返回路径 `startLoad(win, loginUrl)` 再 `return`（`index.js:1106-1107`）；`expandOtherDisplays` `bindNavigation(sub, false)` 后 `startLoad(sub, targetUrl)`（`index.js:1224-1225`）；`handleLogout` 改 `startLoad(win, loginUrl)`（`index.js:1139`）。残留：`.loadURL(` 恰 2 处（`startLoad` 内 `index.js:177`、打印预览 `previewWin.loadURL(pdfUrl)` `index.js:734`），`prewarmEntry(` 调用恰 1 处（`index.js:175`）。
- **F4 INI 缓存**：新增 `lib/ini-config.js`——`parseIni` 迁入并导出（`:19`）、`loadIniConfig(configPath)` → `{ config, loaded }`（`:41`，按路径 + `mtimeMs` + 大小缓存，结果 `Object.freeze`，`statSync` 失败返回 `{ config:null, loaded:false }` 不缓存否定结果，无 TTL）、`getIniStats()` → `{ reads, hits }`（`:61`）。`getAppConfig`（`index.js:124`）、`getStationIds`（`:279`）、`getScreenConfig`（`:353`）改用它；三处「每次调用都打」的成功日志改为「每配置版本一次」（P2 返工 `5c6abc2`：模块级版本标记，未变文件返回同一冻结对象故只打一次，INI 变更后各自再打一次）（`index.js:141`、`:301`、`:359`，其中 `getAppConfig` 日志按 §4.0 使用 `urlForLog(url)`）；缺失 / 非法配置的 warn / error 保持原样；`isTrustedPrintOrigin`（`index.js:577`）间接受益。
- **F6 展开时重读显示器**：`expandOtherDisplays`（`index.js:1190-1227`）先判 `win.isDestroyed()`（`:1193-1196`），`screen.getAllDisplays()` 现取（`:1206`），跳过主窗口当前所在屏 `screen.getDisplayMatching(win.getBounds()).id`（`:1207`、`:1212`，不再用启动快照主显示器 id），日志打印本次实际显示器数与主窗口所在屏（`:1208`，URL 经 `urlForLog`）；启动期单屏闸门不动。
- **F9 Cookie 值不变不写**：`lib/client-data.js` 新增 `planCookieWrites(origin, payload, written)`（首次或值变化返回 `{ name, value }[]` 并登记 `origin|name → value`，未变不返回）；`index.js` 模块级 `const writtenCookies = new Map()`（`:866`），注入处改按 `cookieWrites` 调 `cookies.set`，日志改为 `[Cookie] 已写入 n/3，其余值未变跳过`（`:972-984`）。
- **F10 全局刷新排除打印预览窗口**：模块级 `const printPreviewWindows = new WeakSet()`（`index.js:495`），`createPrintPreviewWindow` 创建窗口后立即 `add`（`:654`）；全局 `Ctrl+Shift+Delete` 回调跳过预览窗口并判 `window.isDestroyed()` 与 `window.webContents.isDestroyed()`（`:1290-1302`）；`handleLogout` 的窗口回收列表不动。
- **版本与文档**：`package.json` 版本 `1.1.2`；`package-lock.json` 第 3 / 9 行同步 `1.1.2`；`README.md`「项目结构」加 `lib/`、`test/`；本报告与证据按方案落位。

### B3 重新定位行号（方案锚点指 `index.js@401e9c2`）

| 方案锚点（@401e9c2） | @84e906d（B2 后） | B3 后 |
| --- | --- | --- |
| `parseIni` `:47-64` | `index.js:109` | `lib/ini-config.js:19`（导出） |
| `getAppConfig` `:74-81` / 日志 `:94` | `index.js:128` / `:156` | `index.js:110` / `:137` |
| `getStationIds` `:192-199` / 日志 `:217` | `index.js:273` / `:299` | `index.js:266` / `:291` |
| `getScreenConfig` `:267-270` / 日志 `:283` | `index.js:333` / `:357` | `index.js:325` / `:342` |
| `isTrustedPrintOrigin` `:491` | `index.js:558` | `index.js:552` |
| `createWindow` options 注释 `:756-763` / `loadUrl` `:770` / 加载 `:808-812` | 注释 `:870-877` / `:886` / `:929` | 注释 `:868-875` / 已移除；`createWindow` `:876`；`startLoad` `:174-179` |
| `createWindowOnScreen` `:1003-1015` / `:1121` | `:1094` / `:1113` | `:1087` / `:1106-1107`（提前返回前 `startLoad`）、` :1230-1231` |
| `handleLogout` `:1051` | `:1145` | `:1139`（`startLoad`） |
| `expandOtherDisplays` `:1096-1103` / `:1108-1116` | `:1198` / `:1217-1225` | `:1190-1227`（F6 `:1206-1212`、F7 `:1224-1225`） |
| `printTasks` `:432` / `createPrintPreviewWindow` `:573-590` / 全局快捷键 `:1204-1206` | `:501` / `:620` / `:1289-1298` | `:493-495` / `:614-739`（`add` `:654`）/ `:1290-1302` |

## 4. 闸结果

| 闸 | 结果 |
| --- | --- |
| G1 语法 `node --check`（index.js、preload.js、lib/*.js、test/*.js） | PASS（证据 `node-check.txt`） |
| G2 单测 `npm run test:unit` | PASS，19/19（U1–U19；B2 14/14 + B3 U15–U19；方案 §10.2 的 `node --test test/` 在本机 Node 22.19.0 不可用，沿用 B2 落实的 `npm run test:unit`） |
| G3 范围 `git show --stat HEAD` | PASS：恰为 §2 B3 文件清单（代码 8 项 + docs 报告/证据 5 项，`preload.js` / `iscs.ini` 未动） |
| G4 残留 | PASS：`.loadURL(` 2 处（`index.js:177`、`:734`）；`prewarmEntry(` 调用 1 处（`:175`）；`"version": "1.1.2"` 在 `package.json:3` 与 `package-lock.json:3/:9`；`git diff --check` 通过 |
| G5 打包白名单 | PASS：`npm run package:dir -- -c.electronDist=<缓存 electron-v45.8.2-win32-x64.zip>` exit=0；`asar list` 为 `\index.js`、`\iscs.ini`、`\lib\client-data.js`、`\lib\ini-config.js`、`\lib\nav-state.js`、`\package.json`、`\preload.js`；`test/` 未进包（证据见主仓库私有验证目录 `plans/.verify/electron-multiscreen-0b/B3/g5-package-build.log`、`g5-asar-list.txt`） |

## 5. 单测输出摘要

`npm run test:unit`（`node --test`）：`# tests 19 / # pass 19 / # fail 0`（完整输出见 `evidence/electron-multiscreen/0B/unit-tests.txt`）。新增/覆盖：U1–U9 导航状态与 `classifyUrl`（B2）、U10–U14 注入数据与脚本（B2）、U15 `planCookieWrites`、U16–U19 INI 缓存与 `parseIni`（B3）。

## 6. E2E 与手测结果

- **E2E-0**（B2，修复前对照）：已执行，日志出现 `[localStorage] 已清理本地存储，刷新页面重试（第 1 次）`，证明问题存在（证据见方案 §7 B2）。
- **E2E-1**（B2）：已执行并通过。
- **E2E-1 在 B3 上复跑**（2026-12-31，经用户同意执行）：真实 `index.js` + `METRO_DEV=1` + `METRO_DEV_URL=http://127.0.0.1:<刚释放的临时端口>/web/metro/login` + 临时 `--user-data-dir`（`env -u ELECTRON_RUN_AS_NODE`，未绑定 8001），单显示器路径。日志顺序：`[Screen] 未开启分屏或仅一个显示器，保持单窗口。` → `[入口] 刷新入口缓存失败，按常规加载： net::ERR_CONNECTION_REFUSED` → `[加载失败][主框架] code=-102，描述=ERR_CONNECTION_REFUSED，URL=http://127.0.0.1:<端口>/web/metro/login` → `[inject] 主框架加载失败（错误页），跳过写入`；**无**「已清理本地存储」、**无**「检测到登录成功」、**无** Cookie 写入。**PASS**（证据 `evidence/electron-multiscreen/0B/e2e-1.log`，无查询串 / 无 projectId / 无 MAC 值）。
- **E2E-2**（共享存储保留）：B2 时经用户同意跳过，未执行。
- **手测**（用户执行）：M-0B-1…7 未执行（0B 手测默认在现场；若本机接真实第二显示器可按 §10.5 执行 M-0B-1/2/6）；B1 遗留 M-B1-1…7 仍待用户；装包冒烟启动留给用户（当前 `dist/` 为 B3 打包产物，版本 1.1.2）。

## 7. 偏离方案之处

1. **F7 `startLoad` 不 `return win.loadURL(url)`**：方案 §4.4 伪代码写作 `prewarmEntry(url).finally(() => { 判有效 → return win.loadURL(url) })`。在 Electron 45.8.2 上用隐藏窗口探针实测：把 `loadURL` 的 Promise 从 `.finally` 回调返回，加载失败时 `.finally` 派生的 Promise 成为未处理 rejection（`process.on('unhandledRejection')` 计数 1）；不 return 的写法计数 0（探针与日志见主仓库私有验证目录 `plans/.verify/electron-multiscreen-0b/B3/probe-finally-return.js` / `.log`）。原因是 `electron.d.ts` 所述的 noop rejection handler 只挂在 `loadURL` 原 Promise 上，不覆盖 `.finally` 派生 Promise。实现改为在判有效后直接调用 `win.loadURL(url)`（不 return、不追加 `.catch`），失败仍由 `did-fail-load` 记录，语义与方案意图一致。
2. **`getAppConfig` 成功日志**：按 F4 改为「每配置版本一次」时（P2 返工 `5c6abc2`），同时依 §4.0「改动的日志行 URL 一律 `urlForLog()`」把该行 URL 入参改为 `urlForLog(url)`（去查询串）；`getStationIds` / `getScreenConfig` 成功日志无 URL 不变；缺失/非法配置的 warn / error 未动。
3. **F4 实现细节**：`loadIniConfig` 在 `statSync` 成功后 `readFileSync` 抛错时不吞错（交回调用方现有 catch 打原 error 日志、回退默认值），与方案「`fs.statSync` 失败 → null」的边界一致；缓存不做 TTL、不缓存否定结果。
4. **B3 验证脚本**：E2E 包装脚本 `e2e-1-runner.js`、F7 探针与全部闸日志放在 mainPlatform 私有验证目录（`plans/.verify/electron-multiscreen-0b/B3/`），不入 Electron 仓库；仓库内证据只保留方案列出的 4 个文件。
5. 沿用 B2 已记录偏离：`"test:unit": "node --test"`（方案字面 `node --test test/` 在 Windows Node 22.19.0 报 MODULE_NOT_FOUND）；U7 默认端口断言改用不同路径；`did-start-navigation` 首参 `details`（`84e906d` 已返工）。

## 8. 未解决问题

- **手测 M-0B-1…7**（及 B1 遗留 M-B1-1…7）待用户执行；本机为单显示器，展开/登出链路（M-0B-1/2/6）需真实双屏或在现场验证；本机无法 E2E 覆盖多屏展开/登出逻辑（由 U1–U9 与 `/review` 覆盖）。
- **现场问题 5**（leveldb 损坏/被锁时是否彻底删除 F2 恢复路径）、**现场问题 6**（401 跳转路径与登录路径不一致）、**批 2 `[ScreenPerf]` 日志**（0B 合并后在 master SHA 上重新定位）、**Stage 1**（展开两条路径 + 防抖/上限等待）均按方案留待后续。
- **修复后基线重采**：0B 装包发布后由现场按 0A-07 重采，不在本批内。
- **已知副作用（R7）**：DevTools 手动清 Cookie 后本进程内不再补写（`writtenCookies` 仍记旧值），因 Cookie 无 Web 消费者，仅记录。
- **既有日志打印 MAC（R10）**：方案 R10 所列既有打印 MAC 的日志行属范围外，本批未改，留给批 2 日志设计统一处理。
- **0B 合并与 push**：均未执行，待 B3 `/review` 通过、ChatGPT 复审 0A-r1 无「必须修订」、用户确认。
