# 0A-01 原始代码调用链审查报告（交付物 1）

- 任务：electron-multiscreen-perf / Stage 0A 批 1
- Electron 仓库：`web-electron-app-main` 分支 `master`，commit `401e9c2`（`401e9c2565b3d074b316b5e27131dc3a82804718`，与 `origin/master` 同步）
- Web 仓库（只读参考）：`mainPlatform` 分支 `tianjin`，commit `5c425aa74`
- 运行时：Electron 45.8.2 / Chromium 156.0.8078.159 / Node 24.24.0
- 日期：2026-12-30
- 修订：2026-12-31（0A-r1，按独立审查意见修订，逐条见文内「2026-12-31 修订」标记；已核实事实与行号未改写）
- 基点说明：Electron `master` 已前移至 `6e77902`（`electron-dev-url-env` 合并），本报告行号仍指 `401e9c2`，换算规则见 `electron-multiscreen-0b-plan.md` §3.7
- 证据：`docs/zcode-output/evidence/electron-multiscreen/0A/probe-navigation-events-45.8.2.log`（下称「探针日志」）与同目录其余 4 个文件

> 说明：本报告依据方案 §3.2、§3.3、§3.4 的已核实事实展开，不改写其判定。除明确标注【推断】外，均为【已核实】（代码行号或探针日志行号）。`index.js` 行号均指 `master@401e9c2`；Web 侧行号指 `tianjin@5c425aa74`。

## 1. 审查范围与方法

- 只读审查文件：`index.js`（1230 行）、`preload.js`（24 行）、`iscs.ini`（62 行）、`package.json`（63 行）；Web 侧只引用已核实行号（`src/pages/metro/login/index.tsx`、`src/pages/metro/main/HtmlWrapper.tsx`、`src/utils/request.js` 等）。
- 行为验证：仓库外探针 `probe-navigation-events.js` 在 Electron 45.8.2 / Chromium 156 下用本机回环页面复现导航事件序列（日志 64 行）；探针运行方式与结果见 `zero-change-tools-check.md`。
- 本批不修改任何业务代码、不调整加载调度（V1.2 §3.8）；无修改前后差异可列（见方案 §9）。

## 2. 进程、窗口与 Session 模型

- 一个主进程 + 每窗口一个 Renderer + GPU/Utility 进程（Electron 标准多进程模型）。
- 所有业务窗口与打印预览窗口共用 `defaultSession`：`createWindow()` 未设置 `partition`，注释明确「同一进程内所有窗口共享 defaultSession，localStorage/Cookie/Application 数据统一一份」【已核实】`index.js:763`、`index.js:784-798`；`index.js:992` 注释「所有窗口共享同一 session 的 Cookie，免重复登录、数据只有一份」。
- 主窗口与副屏窗口均由 `createWindow()`（`index.js:764-984`）创建；打印预览窗口由 `createPrintPreviewWindow()`（`index.js:551-679`）单独创建。
- 窗口全局集合：`BrowserWindow.getAllWindows()` 在登出清理（`index.js:1036-1040`）与全局清缓存刷新（`index.js:1204-1206`）中直接遍历，未区分业务窗口/预览窗口。

## 3. 启动与配置读取链

启动入口：`app.whenReady().then(async () => { ... })`【已核实】`index.js:1174-1214`：

1. `cleanupStalePrintTempDirs()`（`:1176`，清理上次遗留的打印临时目录）。
2. `const startupCfg = getScreenConfig()`（`:1183`）→ 若 `clearCacheOnStartup=true` 执行 `clearCache()`（`:1184-1187`）。
3. `createDesktopShortcut()`（`:1193`，仅 Linux 生效）。
4. `createWindowOnScreen()`（`:1195`）：
   - `const cfg = getScreenConfig()`（`:995`）——**`getScreenConfig()` 在启动期被读两次**（`:995` 与 `:1183`），每次都 `fs.existsSync` + `fs.readFileSync` + `parseIni`（`:268-270`）并打一行配置日志（`:283`）。
   - `const allDisplays = screen.getAllDisplays()`（`:996`）。
   - `const loginUrl = getAppConfig()`（`:997`）。
   - `const primaryDisplay = screen.getPrimaryDisplay()`（`:998`）——显示器快照只在此处取一次。
   - 主窗口 `createWindow({ display: primaryDisplay, width: cfg.width, height: cfg.height, fullscreen: cfg.fullscreen, url: loginUrl })`（`:1003-1009`）。
   - 若 `!cfg.multiScreen || allDisplays.length <= 1` 直接返回，保持单窗口（`:1012-1015`）。
   - 计算 `loginPath`（`:1018-1019`）、初始化 `expanded = false`（`:1022`）、`loggingOut = false`（`:1024`）。
   - `bindNavigation(win, true)`（`:1121`）。
5. 注册全局快捷键 `CommandOrControl+Shift+Delete`（`:1199-1209`）：清缓存成功后 `BrowserWindow.getAllWindows().forEach(window => window.webContents.reload())`（`:1204-1206`）。

配置读取函数：

| 函数 | 行号 | 读取时机/缓存 | 证据 |
| --- | --- | --- | --- |
| `getAppConfig()` | `index.js:67-100` | 每次调用都读 INI（`fs.existsSync :75`、`fs.readFileSync :80`、`parseIni :81`） | 【已核实】`index.js:75-81` |
| `getStationIds()` | `index.js:191-223` | 每次调用都读 INI（`:193`、`:198`、`:199`），且每次打一行 `[Station] 已加载 stationId` 日志（`:217`）；被 `injectClientData` 每次调用（`:845`） | 【已核实】`index.js:193`、`:198`、`:199`、`:217`、`:845` |
| `getScreenConfig()` | `index.js:257-285` | 每次调用都读 INI（`:268-270`）；启动时 `:995` 与 `:1183` 各一次 | 【已核实】`index.js:268-270`、`:995`、`:1183` |
| `getMacAddress()` | `index.js:130-183` | 成功结果缓存到 `cachedMac`（`:129`、`:132`、`:162`）；获取失败返回 `null` 时不缓存（`:131-132` 注释，`:177-178`、`:180-181` 返回 null） | 【已核实】`index.js:129-132` |

- `CONFIG_PATH`：Windows 为 `C:\Metrolic\iscs.ini`，其它平台 `/etc/Metrolic/iscs.ini`（`index.js:42-44`）。
- `getAppConfig()` 使用配置拼登录地址（`index.js:93`）；缺文件/字段不全/异常时回退 `DEFAULT_URL`（`index.js:45`、`:75-99`）。开发模式下当 `!app.isPackaged && process.env.METRO_DEV === "1"` 直接返回 `DEV_URL`（`index.js:29-30`、`:69-72`）。
- 登录地址形态：`${protocol}://${host}:${port}${path}?projectId=<已脱敏>`（`index.js:93`；按脱敏规则不写实际查询值与项目 ID）。

## 4. 主窗口创建、注入与快捷键

### 4.1 `createWindow(options)`（`index.js:764-984`）

1. 选项与默认：`loadUrl = options.url || getAppConfig()`（`:770`；未传 URL 时也会读一次 INI）。
2. `new BrowserWindow({...})`（`:784-798`）：
   - `frame: false`（`:789`）；
   - `preload: path.join(__dirname, 'preload.js')`（`:791`）；
   - `nodeIntegration: false`、`contextIsolation: true`（`:792-793`）；
   - `backgroundThrottling: false`（`:794-796`，注释说明为避免后台副屏切回前台重新光栅化变慢）。
3. `if (fullscreen) win.setFullScreen(true)`（`:800-803`）——先定位 x/y（`:772-782`）再 `setFullScreen(true)`。
4. `win.loadURL(loadUrl)`（`:812`）。**【2026-12-31 修订｜三-1】**`loadURL` 返回的 Promise 已由 Electron 附 noop rejection handler（`electron.d.ts:6328`），代码不消费其 rejection **不是 Bug**；阶段 1 的 `loadWindowPage` 须显式处理加载结果。
5. 注释：不要自动 openDevTools（开着会显著拖慢组态图渲染与资源加载，`:814-815`）。
6. `win.webContents.on('did-fail-load', (event, errorCode, errorDescription, validatedURL) => { console.error(...) })`（`:819-821`）——只记日志，**未判 `isMainFrame`、未排除 `ERR_ABORTED(-3)`**。
7. 定义 `injectClientData`（`:832-937`）并注册到两个事件（`:940`、`:943-946`）。
8. `before-input-event` 局部快捷键（`:949-981`）：
   - F12 / Ctrl+Shift+I 切换 detached DevTools（`:951-958`）；
   - Ctrl+Shift+R 清缓存并 `win.webContents.reload()`（`:962-971`）；
   - Ctrl+P（macOS 为 Command+P）调用 `openPrintPreview(win)`（`:975-980`，判定函数 `isPrintPreviewShortcut` `:480-485`）。

### 4.2 `injectClientData()` 调用链（`index.js:832-937`）

谁调用它：

- `did-finish-load` → 直接注册 `injectClientData`（`index.js:940`）。
- `did-navigate-in-page` → 包装函数先打日志再调 `injectClientData()`（`index.js:943-946`）。
- 没有任何其它调用方；每次 `did-finish-load` 或 `did-navigate-in-page` 都会触发一次（每个窗口各自绑定一份；副屏经 `bindNavigation(sub,false)` 只绑导航事件，但 `createWindow` 内部已为每个窗口绑定上述两个注入事件，`:1116` → `:940`、`:943-946`）。

函数内部顺序（`index.js:833-937`）：

1. `const url = win.webContents.getURL()`（`:834`）并打印（`:835`）。
2. `if (!/^https?:\/\//i.test(url)) { console.warn(...); return; }`（`:839-842`）——只按 `getURL()` 的字符串前缀判断。**错误页时 `getURL()` 仍返回原 http URL**（探针日志第 33、39、43、49、56、63 行），因此守卫拦不住；脚本本身在错误页上抛 `SecurityError`（探针日志第 51–52 行）。
3. `const mac = getMacAddress(); const stationIds = getStationIds();`（`:844-845`）——每次都调用，`getStationIds` 每次读盘（`:193`、`:198`、`:199`）。
4. 组 `payload = { mac, stationId, stationIdList }`（`:851-855`）：`mac` 原值（可能为 `null`），`stationId` 为 `stationIds.join(',')`，`stationIdList` 为 `JSON.stringify(stationIds)`。
5. 计算 `origin`（`:858-859`）。
6. ① 主进程 Cookie 写入：对 payload 每项调用 `session.defaultSession.cookies.set({ url: origin, name: key, value: String(value == null ? '' : value), path: '/', secure: /^https:/i.test(origin), httpOnly: false })`（`:862-874`）——**每次注入都重写 3 个 Cookie**；`null` 在此被转为 `''`（`:866`）。
7. ② 拼接注入脚本（`:878-907`）：
   - 遍历 payload：`if (localStorage.getItem(k) !== String(v)) localStorage.setItem(k, v)`（`:883-887`）——`mac == null` 时 `String(null) === "null"`，会写入字符串 `"null"`（`:852`、`:884-885`）；
   - 失败（`SecurityError` 等）时 `ok=false` 并记录 `errInfo`，尝试从 `document.cookie` 回填（`:889-904`）。**【2026-12-31 修订｜P0-3】**回填代码在同一注入脚本的失败路径内，localStorage 不可用时同样抛错被吞，实际无效；Web 端也不读 `document.cookie`，不能视为 localStorage 的等价替代（分情况说明见 `0A-02` §3.2、修复口径见 `0A-08` F2）。
8. `win.webContents.executeJavaScript(script, true).then(result => {...}).catch(...)`（`:908-936`）：
   - 成功（`result.ok`）：`writeRetryCount = 0`（`:911`），按 `changed` 记录日志（`:912-916`）；
   - 失败：记录错误（`:918-920`），若 `writeRetryCount < 1`（`:922`）则 `writeRetryCount++`（`:923`）→ `session.defaultSession.clearStorageData({ storages: ['localstorage'] })`（`:924`）→ `.then` 打印 `[localStorage] 已清理本地存储，刷新页面重试（第 N 次）`（`:926`）并 `win.webContents.reload()`（`:927`）；`.catch` 只记录清理失败（`:929`）。
   - `writeRetryCount` 是每个窗口一份的闭包变量（`:832`），因此 N 个窗口各自可触发一次清共享存储 + reload。
   - `:927` 的 `reload()` 未判窗口是否已销毁；若销毁时抛错会被 `:929` 的 `.catch` 记为「清理失败」，不崩溃。
9. `executeJavaScript` 自身 reject 时只记录日志（`:933-936`）。

时序要点：

- 注入绑定晚于 `loadURL`（`:812` 早于 `:940`、`:943`），但同处一个同步段，后注册的监听能收到随后的 `did-finish-load` 与 `did-navigate-in-page`【已核实】探针日志第 3–12 行（第 10 行 `late-same-tick did-finish-load listener FIRED`）、第 17 行（`late-same-tick did-navigate-in-page listener FIRED`）。**【2026-12-31 修订｜三-1】**同 §4.1 第 4 点：`loadURL` 的 Promise 已带 noop handler，未消费 rejection 不构成缺陷。
- 主屏登录走 `history.replaceState`（同文档导航），只触发 `did-navigate-in-page`，**不触发 `did-finish-load`**（探针日志第 13–18 行：无 `dom-ready` / `did-finish-load` / `did-navigate`）【已核实】。
- 重试 reload 发生在 `did-finish-load` 之后的异步回调里；当前没有副屏队列，故暂无与队列完成判断的冲突。

## 5. 登录、登出与副屏展开链

### 5.1 `bindNavigation(browserWin, isPrimary)`（`index.js:1061-1092`）

- `onNavigated = (event, navUrl) => {...}`（`:1062-1076`）：
  - `path = new URL(navUrl).pathname`（失败回退原串，`:1063-1064`）；空路径直接返回（`:1065`）；
  - `path === loginPath` → 打日志并 `handleLogout()`（`:1067-1070`）——对**任意窗口**生效；
  - 否则若 `isPrimary` → 打日志并 `expandOtherDisplays(navUrl)`（`:1071-1075`）；
  - **不判 `isMainFrame`**：`did-navigate-in-page` 对子框架也会触发（签名第 3 个参数为 `isMainFrame`，探针日志第 15 行第 3 个参数为 `true`）。
- 绑定 `did-navigate` 与 `did-navigate-in-page`（`:1077-1078`）——不判 `isMainFrame`。
- 主窗口兜底：`did-finish-load` 时若 `cur` 的 pathname 非空且 `!== loginPath` → `expandOtherDisplays(cur)`（`:1081-1091`）——同样只比 pathname，不校验协议/origin/是否错误页。

### 5.2 `handleLogout()`（`index.js:1030-1056`）

- 全同步；`if (loggingOut) return; loggingOut = true`（`:1031-1032`），函数末尾 `loggingOut = false`（`:1055`）——不跨异步。
- 遍历 `BrowserWindow.getAllWindows()`：非主窗口且未销毁则 `w.destroy()`（`:1036-1040`）。
- `expanded = false`（`:1042`）。
- 主窗口未销毁时：读取当前 `getURL()` 解析 pathname（`:1045-1048`）；若 `curPath !== loginPath` 则 `win.loadURL(loginUrl)`（`:1049-1052`）。
- 无队列/定时器取消逻辑（当前没有队列）。

### 5.3 `expandOtherDisplays(currentUrl)`（`index.js:1095-1118`）

1. `if (expanded || loggingOut) return;`（`:1096`）——防重复展开（幂等）。
2. `expanded = true;`（`:1097`）。
3. `targetUrl = currentUrl || win.webContents.getURL() || getAppConfig()`（`:1098`）——不做协议/origin/错误页校验。
4. 遍历 `allDisplays`（`:1101`，启动快照）：
   - `if (display.id === primaryDisplay.id) continue;`（`:1103`，启动快照的主显示器）；
   - `createWindow({ display, width: cfg.width, height: cfg.height, fullscreen: cfg.fullscreen, url: targetUrl })`（`:1108-1114`）——所有副屏加载同一 `targetUrl`；
   - `bindNavigation(sub, false)`（`:1116`）——副屏同样绑定登出监听。
5. 所有副屏在同一个同步调用内创建并 `loadURL`（`:1101-1117`），无并发限制、无间隔、无加载状态管理。
6. 删除/关闭副屏窗口后没有清理 `expanded` 的 `closed` 处理；也没有 `display-added` / `display-removed` 监听。

### 5.4 登录成功与抢跑时序（探针实测）

- 主屏离开登录页：`history.replace('/screen/index/metroMain/<projectId>')`（`login/index.tsx:344`、`:396`；`mainUrl` 固定为 `/screen/index/metroMain/<projectId>`，`login/index.tsx:110`、`:119`），路由定义 `config/route/screen.js:18`，页面组件 `src/pages/metro/main/HtmlWrapper.tsx`（默认 iframe 地址 `/web/main2.html`，`:14`；iframe 在 `:29-42`）。
- 探针复现：第 14 行 `did-start-navigation`（isSameDocument=true）→ 第 15 行 `did-navigate-in-page`（+671ms）→ 同一毫秒级第 16 行 `APP-DECISION: expandOtherDisplays(...)`（+672ms，第 16 行至第 17 行同 tick）→ 第 18 行 `did-stop-loading`。**没有** `did-navigate` / `dom-ready` / `did-finish-load`。
- 此时主屏业务路由刚提交、SPA 组件尚未挂载；主屏此后不会再有 `did-finish-load`，副屏已在同一 tick 内全部启动加载【已核实】探针日志第 13–18 行 + `index.js:1078`、`:1095-1117`。
- 登录后不存在多次跳转/中间路由：`history.replace(mainUrl)` 只在登录成功时执行一次（`login/index.tsx:344`、`:396`），`HtmlWrapper.tsx` 无再跳转【已核实】。
- **【2026-12-31 修订｜P2-7】结论分级**：本节成立的部分——①事件顺序（同文档导航只触发 `did-start-navigation(isSameDocument=true)` 与 `did-navigate-in-page`，导航→展开决策间隔 1ms、全部副屏同 tick 启动）探针已验证，且 1ms 只是先后证据、不是性能数据；②展开调用关系（`onNavigated` → `expandOtherDisplays` 同步循环建窗 + `loadURL`）代码已验证。未测的部分——③资源竞争程度（归 `0A-04` H1/H3/H4 采集）；④主屏组件挂载时刻（只能确定晚于探针第 15 行）。

### 5.5 Web 侧会话与登出链（只读参考 `tianjin@5c425aa74`）

- 副屏免登录依赖共享 `defaultSession` 的 localStorage：`request.js:84-114` 从 `projectCurrentUser`/`currentUser` 取登录令牌放入请求头（令牌键名见该区间代码），`:76` 为 `credentials:'include'`【已核实】。
- Web 端登出走 `localStorage.clear()`（`useOnlineTimer.js:19-20`），会连带清掉注入的 `mac`/`stationId`，所以主进程有 `did-navigate-in-page` 补写（`index.js:826-831`、`:943-946`）【已核实】。
- 401 处理是整页跳转到 `/<platformNameTag>/user/login`（`request.js:38-50`），与 Electron 认的 `/web/metro/login` 是否一致**未核**（`platformNameTag` 取自全局配置），列入现场待确认问题。
- `public/main2.html` 480 行、13,698 字节，未发现 `?v=`、`?t=`、`Date.now()` 类缓存失效参数【已核实】。
- Cookie 预写入**不做**：Web 端读 `mac`/`stationId` 的 8 处全部读 localStorage（`models/base.js:30,63,117`、`UserDropdown.jsx:109`、`systemManage/index.jsx:46`、`alarmPermission.js:125`、`AlarmPanel.jsx:316,651`、登录页与锁屏）；`document.cookie` 无相关读取；登录页在提交时才读（`login/index.tsx:283`）。
- **【2026-12-31 修订｜三-2】blob 核对与摘录**：本节引用的 Web 文件已于执行当日在 `5c425aa74` / `5988b4eae` / `b8f37cf44` / `2a641233b`（当日 `tianjin` HEAD）四基点重核 blob，所引语句内容全部未变；行号漂移（`login/index.tsx:283→:282`、`:344→:343`、`:396→:395`，`:110`/`:119` 不变；`request.js:50→:55`、`:76→:82`、`:88-107→:94-113`；`LockScreen.jsx:114→:115`）与关键行 `git show` 摘录（MAC 默认值、token 字段名、projectId 脱敏）见 `0A-README` 「Web 证据 blob 核对表」及证据文件 `evidence/electron-multiscreen/0A/web-evidence-2026-12-31.txt`。

## 6. 打印预览与全局缓存清理链（与多屏相关的旁路）

- 入口：`preload.js:3-24` 暴露 `electronAPI.closeApp / clearCache / printPreview`；快捷键 Ctrl+P（`index.js:975-980`）；IPC `print:preview`（`index.js:1147-1170`，校验主框架、可信 origin、来源窗口）。
- `openPrintPreview(sourceWin)`（`index.js:683-754`）：来源窗口检查（`:684-687`）→ `startPrintTask(sourceContents)` 取锁（`:689`，锁在 `printTasks` WeakMap `:432`，底层 Promise settle 后释放 `:511-524`）→ `waitForPrintTask`（`:706`，超时 60s `:417`）→ `fs.promises.mkdtemp` 写 `preview.pdf`（`:722-724`）→ `createPrintPreviewWindow(...)`（`:741`）→ 失败统一清理临时目录（`:748-752`）。
- `createPrintPreviewWindow(...)`（`index.js:551-679`）：`new BrowserWindow`（`:573-590`，`show:false`、无 preload、sandbox）→ `will-navigate` 只允许本次 PDF（`:617-622`）→ `setWindowOpenHandler(() => ({ action: 'deny' }))`（`:623`）→ `will-attach-webview` 拦截（`:624`）→ 来源窗口关闭时销毁预览窗口（`:632-650`）→ `closed` 清理临时目录（`:643-647`）→ `did-fail-load` 只认主框架且排除 `-3`（`:654-658`，可作为业务窗口 `did-fail-load` 的对照写法）→ `did-finish-load` 显示并设标题（`:662-668`）→ `loadURL(pdfUrl)` 的 `ERR_ABORTED` 不视为失败（`:670-677`）。
- 全局 `CommandOrControl+Shift+Delete`（`index.js:1199-1209`）：`clearCache()`（`index.js:355-393`，清 HTTP 缓存 `:360`、`cachestorage/serviceworkers/filesystem` `:364-370`、全部 Cookie `:380-384`）成功后 `BrowserWindow.getAllWindows().forEach(w => w.webContents.reload())`（`:1204-1206`）——**未排除打印预览窗口，也未判窗口是否已销毁/导航是否有效**。
- `Ctrl+Shift+R` 只注册在业务窗口的 `before-input-event`（`:962-971`），不影响预览窗口。

## 7. 结论与未解决问题

结论（均与方案 §3.4 一致）：

1. 主屏导航抢跑成立（P0）；主屏登录后无 `did-finish-load`（探针日志第 13–18 行）。
2. 启动时服务器不可达的 P0 链成立：错误页 `did-finish-load` → 注入 `ok=false` → 清共享 localStorage + reload（`index.js:839-842`、`:922-930`；探针日志第 30–39、50–52 行）。
3. 2.2 原描述不成立、换形态成立（P1）：错误页不触发 `did-navigate`，但 `did-finish-load` 兜底会在错误页上展开（`index.js:1082-1090`；探针日志第 53–63 行）。
4. 2.5 顺序成立但当前无触发条件（P2）：`loadURL` 早于监听注册，但同一同步段（`index.js:812` 与 `:940`、`:943`、`:1077-1082`；探针日志第 3–12、17 行）。
5. 2.3（P0）、2.4（P1）、2.6（P1）、`mac == null` 值不一致、打印预览被全局刷新误伤、`onNavigated` 不判 `isMainFrame` 均成立或为潜在缺陷（详见 `0A-02`）。

未解决/待现场确认：

- 现场安装包版本与 Electron 版本（若仍 39.x，探针两条需在现场版本复测）。
- 401 跳转目标与 `/web/metro/login` 是否一致（`request.js:38-50` 的 `platformNameTag`）。
- 现场「慢」的具体阶段与业务数据量、显示环境（见 `0A-README` 待确认清单）。
- 浏览器层性能占比（CPU/GPU/网络）属于后续数据判定，本报告不做结论（见 `0A-04`）。
