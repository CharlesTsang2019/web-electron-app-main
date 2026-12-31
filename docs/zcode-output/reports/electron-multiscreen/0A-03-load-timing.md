# 0A-03 原始加载时序图（交付物 3）

- 任务：electron-multiscreen-perf / Stage 0A 批 1
- Electron 仓库：`web-electron-app-main` 分支 `master`，commit `401e9c2`（`401e9c2565b3d074b316b5e27131dc3a82804718`）
- Web 仓库（只读参考）：`mainPlatform` 分支 `tianjin`，commit `5c425aa74`
- 运行时：Electron 45.8.2 / Chromium 156.0.8078.159 / Node 24.24.0
- 日期：2026-12-30
- 修订：2026-12-31（0A-r1，按独立审查意见修订，逐条见文内「2026-12-31 修订」标记；已核实事实与行号未改写）
- 基点说明：Electron `master` 已前移至 `6e77902`（`electron-dev-url-env` 合并），本报告行号仍指 `401e9c2`，换算规则见 `electron-multiscreen-0b-plan.md` §3.7
- 证据：`docs/zcode-output/evidence/electron-multiscreen/0A/probe-navigation-events-45.8.2.log`（下称「探针日志」，64 行）

> 约定：标「探针」的时序与探针日志行号逐行对应（URL 查询串按脱敏规则写成 `?projectId=<已脱敏>`，不影响事件顺序）；标「代码」的时序由 `index.js@401e9c2` 行号得出；推断项标【推断】。

## 1. 时间基准（V1.2 §3.1）

- **T0**：主屏登录成功、开始离开登录页进入业务页面的时刻。在 `index.js` 语义中对应主窗口 `did-navigate-in-page` 触发 `onNavigated` → `expandOtherDisplays` 的瞬间（`index.js:1071-1075`、`:1095-1098`）；探针中为第 15 行（+671ms）至第 16 行（+672ms）。**【2026-12-31 修订｜P1-4】T0 的精确值只能由批 2 `[ScreenPerf]` 日志（导航事件时间戳）捕获；零改动录屏无法直接观测 T0 本身。**
- **T_login_click**【2026-12-31 修订｜P1-4】：用户点击登录按钮的那一帧，零改动录屏可回看逐帧定位。它与 T0 相差「登录接口耗时 + 路由提交」，两者不可混用；零改动轮次以 T_login_click 为主观测点，T0 待批 2 补齐（`0A-07` §6/§8.1 已同步）。
- 需要区分的时间点（V1.2 §3.1）：导航完成时间 / DOM 可用时间 / 业务接口完成时间 / 组态图可见时间 / 用户可操作时间。**不能把 `did-finish-load` 直接视为业务就绪**（V1.2 §3.1）。
- 原始代码可观测性现状：
  - 主屏登录是 SPA 同文档导航：登录后**没有**新的 `dom-ready` 或 `did-finish-load`（探针日志第 13–18 行）【已核实】。
  - 主进程日志（`[Screen]` 等）无法用 `--enable-logging=file --log-file` 零改动落盘（`zero-change-tools-check.md` T1），因此零改动计时只能靠录屏/人工可见时刻；批 2 的 `[ScreenPerf]` 日志将补齐事件时间戳。

## 2. 主链时序图（代码 + 探针）

### 2.1 应用启动 → 登录页加载

```
主进程（代码）                                          主窗口（探针实测事件）
app.whenReady()                         index.js:1174
 ├ cleanupStalePrintTempDirs()          :1176
 ├ getScreenConfig()  [启动第 1 次读]     :1183
 ├ (可选 clearCacheOnStartup)           :1184-1187
 ├ createDesktopShortcut()  [仅 Linux]   :1193
 └ createWindowOnScreen()               :1195
    ├ getScreenConfig() [第 2 次读]       :995
    ├ screen.getAllDisplays()           :996
    ├ getAppConfig()                    :997
    ├ screen.getPrimaryDisplay()        :998
    ├ createWindow(main)                :1003  → :764-984
    │  ├ new BrowserWindow (x/y,         :784-798
    │  │  frame:false, preload,          :789-793
    │  │  backgroundThrottling:false)    :794-796
    │  ├ setFullScreen(true)             :800-803
    │  ├ win.loadURL(loginUrl)           :812
    │  ├ on did-fail-load (仅日志)        :819-821
    │  ├ on did-finish-load → inject     :940
    │  ├ on did-navigate-in-page → inject:943-946
    │  └ on before-input-event           :949-981
    ├ bindNavigation(win, true)          :1121 → :1061-1092
    │  ├ on did-navigate / in-page       :1077-1078
    │  └ on did-finish-load 兜底          :1081-1091
    └ (单窗口/未开分屏则返回)              :1012-1015

── 窗口加载登录页（探针日志第 3–12 行）────────────────────────────────────
+204ms  did-start-loading                                        [第 3 行]
+205ms  did-start-navigation (login URL, 非 same-document)       [第 4 行]
+361ms  did-frame-navigate (200 OK)                              [第 5 行]
+362ms  did-navigate (200 OK)                                    [第 6 行]
+362ms    → APP-DECISION: handleLogout()  [启动时误入登出分支，空跑] [第 7 行]
+369ms  dom-ready                                                [第 8 行]
+412ms  did-finish-load                                          [第 9 行]
+413ms    → late-same-tick did-finish-load listener FIRED        [第 10 行]
+413ms  loadURL promise resolved                                 [第 11 行]
+414ms  did-stop-loading                                         [第 12 行]
```

说明：

- 第 7 行的 `handleLogout()` 是 `onNavigated` 对任意窗口「回到登录页」路径的处理（`index.js:1067-1070`）；启动加载登录页时主窗口未销毁、`expanded=false`、`curPath===loginPath`，不产生副作用【已核实】`index.js:1030-1056`。
- 第 10 行验证「监听晚于 `loadURL` 但同一同步段仍能收到」（`index.js:812` 早于 `:940`；探针日志第 10 行）【已核实】。

### 2.2 登录成功（SPA 同文档导航）→ 副屏抢跑展开

```
Web 登录页（代码，tianjin@5c425aa74）                  主进程（代码/探针）
用户点击登录 → 接口成功
history.replace('/screen/index/metroMain/<projectId>')
  login/index.tsx:344 / :396
  mainUrl 固定 login/index.tsx:110 / :119
      │
      ▼
                                              ── 探针日志第 13–18 行 ──
                                              +670ms did-start-loading             [第 13 行]
                                              +670ms did-start-navigation          [第 14 行]
                                                     (login URL → business URL,
                                                      isSameDocument / isMainFrame=true)
                                              +671ms did-navigate-in-page          [第 15 行]
                                                     isMainFrame=true
                                              +672ms   → APP-DECISION:
                                                         expandOtherDisplays(url) [第 16 行]
                                              +672ms   → late-same-tick did-navigate-in-page
                                                         listener FIRED           [第 17 行]
                                              +672ms did-stop-loading              [第 18 行]

expandOtherDisplays(currentUrl)                index.js:1095-1118
 ├ if (expanded || loggingOut) return          :1096
 ├ expanded = true                              :1097
 ├ targetUrl = currentUrl || getURL() || ...    :1098
 └ for (display of allDisplays)                 :1101   ← 启动快照
     ├ skip primary by id                        :1103
     ├ createWindow({ display, ..., url: targetUrl }) :1108-1114
     │    ├ new BrowserWindow                    :784-798
     │    ├ setFullScreen(true)                  :802
     │    └ win.loadURL(targetUrl)               :812
     └ bindNavigation(sub, false)                :1116
  （以上循环全部在同一个同步 tick 内完成，无并发/间隔/加载状态）

副屏（每个副屏各自）：did-start-loading → did-start-navigation（业务 URL）
  → did-frame-navigate → did-navigate → dom-ready → did-finish-load → inject
  → did-stop-loading；副屏不再有 fallback 展开（isPrimary=false :1081-1091）
```

关键结论：

- **【2026-12-31 修订｜P2-7】本节结论四级分级**：①事件顺序——探针已验证（导航→展开决策 1ms、全部副屏同 tick 启动；1ms 只是先后证据，**不是性能数据**）；②展开调用关系——代码已验证（同 tick 同步循环建窗 + `loadURL`，见下图 `expandOtherDisplays` 段）；③资源竞争程度——未测（归 `0A-04` H1/H3/H4、`0A-07` 现场采集）；④主屏业务组件挂载时刻——未测（只能确定晚于探针第 15 行）。以下条目属①②与④的近似表述。

- 展开决策与 `did-navigate-in-page` 间隔 1ms（第 15 行 +671ms → 第 16 行 +672ms），且全部副屏在同一 tick 内开始加载（第 16–18 行同为 +672ms）【已核实】探针日志第 15–18 行 + `index.js:1101-1117`。
- 主屏登录后没有新的 `did-navigate` / `dom-ready` / `did-finish-load`；此后只有 Web 端 SPA 路由切换、`HtmlWrapper` 加载 iframe `/web/main2.html`（`HtmlWrapper.tsx:14`、`:29-42`）与组态图渲染（`main2.html` 480 行、13,698 字节）【已核实】探针日志第 13–18 行 + Web 侧代码行号。
- 主屏业务组件挂载、路由 chunk 与 iframe 加载完成的具体时刻，探针未直接测量（白屏页无业务资源）；只能确定其晚于第 15 行【推断】。

### 2.3 登出（任意窗口回到登录页）

```
任意窗口：did-navigate / did-navigate-in-page（pathname === loginPath）
  onNavigated  index.js:1067-1070
      │
      ▼
handleLogout()  index.js:1030-1056（全同步）
 ├ if (loggingOut) return                 :1031
 ├ loggingOut = true                      :1032
 ├ for w of BrowserWindow.getAllWindows() :1036-1040
 │    if w !== main && !w.isDestroyed() → w.destroy()
 ├ expanded = false                       :1042
 ├ if (!win.isDestroyed())                :1045
 │    cur = win.webContents.getURL()       :1046
 │    curPath = new URL(cur).pathname      :1048
 │    if (curPath !== loginPath) → win.loadURL(loginUrl)  :1049-1052
 └ loggingOut = false                     :1055
      │
      ▼
主窗口 loadURL(loginUrl) → did-navigate → onNavigated → handleLogout()
（此时其余窗口已销毁，curPath 已是 loginPath，不再重载；loggingOut 不跨异步）
```

- `loggingOut` 在同一函数内置位与复位（`index.js:1032`、`:1055`），不跨异步；没有队列/定时器取消逻辑（当前无队列）【已核实】。
- 副屏被销毁后没有 `closed` 清理 `expanded` 的处理；`expanded` 只能在 `handleLogout` 里复位（`index.js:1042`）或下次展开时由 `handleLogout` 复位【已核实】。
- Web 端登出会 `localStorage.clear()`（`useOnlineTimer.js:19-20`），清掉注入的 `mac`/`stationId`；随后回登录页的 `did-navigate-in-page` 触发注入补写（`index.js:943-946`）【已核实】。

### 2.4 启动时服务器不可达（P0 链，探针日志第 30–39、50–52 行）

```
新窗口 loadURL(login URL)，服务器不可达（探针第 30–39 行）：
+3253ms did-start-loading                              [第 31 行]
+3254ms did-start-navigation                           [第 32 行]
+3269ms did-fail-provisional-load (-312, isMainFrame=true) [第 33 行]
+3270ms did-fail-load (-312, isMainFrame=true)          [第 34 行]
+3271ms dom-ready                                       [第 35 行]
+3272ms did-finish-load                                 [第 36 行]  ← 没有 did-navigate
+3272ms loadURL promise rejected                        [第 37 行]
+3273ms did-stop-loading                                [第 38 行]
+4787ms final getURL() = 仍是 login URL（http）          [第 39 行]

index.js 在此序列上的行为：
  did-finish-load → injectClientData (index.js:940)
    getURL() = http URL（探针第 39 行）→ ^https? 守卫放行 (index.js:839-842)
    → executeJavaScript 在 chrome-error:// 错误页上执行
      → 读 localStorage 抛 SecurityError → result.ok=false
        （探针第 51–52 行 [E-A]/[E-D]：href=chrome-error://chromewebdata/）
    → index.js:922-930：writeRetryCount<1 → clearStorageData(localstorage)
      → 日志「已清理本地存储，刷新页面重试（第 1 次）」→ win.webContents.reload()
```

- DNS 不可达形态（探针第 40–49 行）：`did-fail-provisional-load`/`did-fail-load` 约 11.3 秒后才出现（第 43 行 +16157ms，-105 `ERR_NAME_NOT_RESOLVED`），随后同样 `dom-ready` → `did-finish-load` → `loadURL` reject → `did-stop-loading`，`getURL()` 仍为目标 URL（第 49 行）【已核实】。
- 关键点：失败页没有 `did-navigate`，但 `did-finish-load` 照常触发；`getURL()` 返回目标 http URL 而非错误页地址【已核实】探针日志第 33–39、43–49、50–52 行。
- **【2026-12-31 修订｜P0-2/P2-7】错误类型标注**：情况 A（第 30–39 行）加载的是**端口 1**，错误码 `-312` 为 `ERR_UNSAFE_PORT`（Chromium 拦截不安全端口），**不是**连接拒绝；情况 D（第 40–49 行）为 DNS 解析失败 `-105 ERR_NAME_NOT_RESOLVED`。「登录 URL + 连接拒绝」的组合尚未覆盖（探针 G 待补，未执行，见 `0A-README` 未解决问题 10）。

### 2.5 业务 URL 加载失败（错误页兜底展开，探针日志第 53–63 行）

```
新窗口 loadURL(业务 URL)，端口拒绝连接（探针第 53–63 行）：
+17706ms did-start-loading                              [第 54 行]
+17707ms did-start-navigation                           [第 55 行]
+17725ms did-fail-provisional-load (-102 ERR_CONNECTION_REFUSED, isMainFrame=true) [第 56 行]
+17726ms did-fail-load (-102, isMainFrame=true)         [第 57 行]
+17727ms dom-ready                                       [第 58 行]
+17727ms did-finish-load                                 [第 59 行]
+17728ms APP-DECISION(fallback): expandOtherDisplays(业务 URL) [第 60 行]
+17728ms loadURL promise rejected                        [第 61 行]
+17729ms did-stop-loading                                [第 62 行]
+19236ms final getURL() = 仍是业务 URL（http）           [第 63 行]

index.js 在此序列上的行为：
  主窗口兜底 did-finish-load（index.js:1082-1090）只比 pathname
  → path !== loginPath → expandOtherDisplays(<失败的业务 URL>)
```

- 对照：单窗口已提交过页面后再 `loadURL` 到不可达端口（探针第 19–29 行，-312）事件序列相同（第 23–29 行），`getURL()` 仍是尝试目标（第 29 行）【已核实】。
- **【2026-12-31 修订｜P0-2/P2-7】错误类型标注**：情况 F（第 53–63 行）在安全动态端口 14155 上复现的是 `-102 ERR_CONNECTION_REFUSED`，但探测目标是**业务 URL**；「登录 URL + 连接拒绝」（探针 G）未执行，该形态下登录页场景的错误页兜底行为待补测。

## 3. 与多屏相关的窗口创建/注入/监听时间线（代码）

| 时间点 | 主窗口 | 每个副屏 | 证据 |
| --- | --- | --- | --- |
| 应用启动 | `createWindow` → `loadURL(loginUrl)`（`:1003`、`:812`） | 尚未创建 | 【已核实】`index.js:1003-1009` |
| 登录页加载 | `did-finish-load` → 注入（`:940`）；`did-navigate` → `handleLogout`（`:1067-1070`） | — | 【已核实】探针第 6–12 行 |
| 登录成功（T0） | `did-navigate-in-page` → `expandOtherDisplays`（`:1078`、`:1095`） | 同 tick `createWindow` + `loadURL`（`:1108-1114`） | 【已核实】探针第 13–18 行 |
| 副屏加载 | 无新 `did-finish-load` | 各自 `did-finish-load` → 注入（`:940`）；绑 `did-navigate`/`did-navigate-in-page`（`:1116`→`:1077-1078`） | 【已核实】代码 |
| 任意窗口回登录页 | `onNavigated` → `handleLogout`（`:1067-1070`） | `handleLogout` 销毁副屏（`:1036-1040`） | 【已核实】代码 |

## 4. 待批次 2 日志补齐的时间点

- 主屏 `did-navigate-in-page` 的精确时间（T0）、副屏 `win-created`、`did-start-navigation`、`dom-ready`、`did-finish-load`、`did-fail-load`（含 `isMainFrame`/错误码）、`inject-start/skip/done`、`expand-start/end`、`logout`。
- 业务接口完成与组态图可见时刻无法由导航事件直接得到；批 2 日志只覆盖 Electron 事件与资源指标，业务可见时间仍由录屏/人工计时与 Network 面板（`0A-06`）观测。
- 诊断日志字段与事件清单见 `0A-05` 第 5 节。
