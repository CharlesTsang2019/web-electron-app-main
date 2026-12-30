# 0A-08 后续低风险修复建议（交付物 8，只写建议不写代码）

- 任务：electron-multiscreen-perf / Stage 0A 批 1
- Electron 仓库：`web-electron-app-main` 分支 `master`，commit `401e9c2`（`401e9c2565b3d074b316b5e27131dc3a82804718`）
- Web 仓库（只读参考）：`mainPlatform` 分支 `tianjin`，commit `5c425aa74`
- 运行时：Electron 45.8.2 / Chromium 156.0.8078.159 / Node 24.24.0
- 日期：2026-12-30
- 证据：`docs/zcode-output/evidence/electron-multiscreen/0A/probe-navigation-events-45.8.2.log`（下称「探针日志」）

> 本交付物只列建议（F1–F10），不含代码改动；实施属 Stage 0B，须在批 2 数据到位、web-selective-refresh 批 3 合并后经单独批准（方案 §5、§11）。

## 1. 建议清单

| 编号 | 建议 | 证据 | 风险 | 依赖 / 备注 |
| --- | --- | --- | --- | --- |
| F1 | 注入前判定页面健康：脚本首行判 `location.protocol` 非 http(s) 即返回跳过；主进程记录每窗口最近一次主框架 `did-fail-load`，失败后的 `did-finish-load` 不注入 | 探针日志第 51–52 行（错误页上执行脚本 `ok=false`，`href=chrome-error://chromewebdata/`）；`index.js:839-842`（只按 `getURL()` 字符串判协议）、`index.js:940`（`did-finish-load` 直接注入） | 低 | 需配合 F8 的主框架 `did-fail-load` 判定；改动属 0B |
| F2 | 删除「清共享 localStorage + reload」分支（`index.js:922-930`），失败只记日志，依赖已有的 Cookie 兜底（`index.js:893-903`）与页内导航补写（`index.js:943-946`） | `0A-02` 2.3；`index.js:922-930`、`:893-903`、`:943-946`；探针日志第 30–39、50–52 行 | 低；需确认现场是否依赖该重试（对应 H7 现场问题 5） | 需在 0B 前拿现场答复/日志（`0A-07` 第 7.2 节关键词 `已清理本地存储，刷新页面重试`） |
| F3 | `mac == null` 时 Cookie 与 localStorage 都写 `''` | `0A-02` `mac == null` 行；`index.js:852`、`:866`、`:884-885`（Cookie 写 `''`，localStorage 经 `String(v)` 存成 `"null"`）；Web 端 `login/index.tsx:283`、`LockScreen.jsx:114` 用 `\|\| 默认值` | 低 | 与 F1/F2 同批可做；注意 localStorage 侧需显式归一化 `null` |
| F4 | INI 启动时读一次并缓存，三个读取函数共用；按 `mtimeMs` 变化重读 | `0A-02` 2.4；`getStationIds` `index.js:193`、`:198`、`:199`（每次打日志 `:217`）；`getScreenConfig` 读两次 `index.js:995`、`:1183`；`getAppConfig` `index.js:75-81`；`getMacAddress` 成功缓存/失败不缓存 `index.js:131-132` | 低 | 需明确配置文件变化后的重新读取策略（V1.2 §2.4） |
| F5 | 业务 URL 判定集中为一个函数（协议 http/https、可解析、origin 与登录 origin 一致、pathname 不是登录路径），展开、兜底、登出共用；`onNavigated` 判 `isMainFrame` | `0A-02` 2.2 与「补充：`onNavigated` 不判 `isMainFrame`」；`index.js:1062-1090` 只比 pathname；探针日志第 53–63 行（第 60 行错误页兜底展开）、第 15 行（`did-navigate-in-page` 带 `isMainFrame` 参数） | 低 | 与 V1.2 §2.2 原则一致；阶段 1 延后展开时也复用同一判定 |
| F6 | `expandOtherDisplays()` 内重新读取 `screen.getAllDisplays()` 与 `screen.getPrimaryDisplay()` | `0A-02` 2.6；`index.js:996`、`:998`（启动快照）、`index.js:1101-1103`（复用快照）；无显示器事件监听 | 低 | 不要求热插拔自动重排（V1.2 §2.6、§八.5） |
| F7 | 监听注册完再 `loadURL` | `0A-02` 2.5；`index.js:812` 早于 `:940`、`:943`、`:1077-1082`；探针日志第 3–12 行、第 17 行（同 tick 后注册监听均收到，当前无触发条件） | 低 | 与 web-selective-refresh 批 3 的预热改在同一处，**排在批 3 之后** |
| F8 | `did-fail-load` 只认主框架，`ERR_ABORTED(-3)` 结合导航任务状态分类 | `0A-02` 2.5；`index.js:819-821`（不判 `isMainFrame`、不排除 -3）；对照打印预览窗口 `index.js:654-658`（`isMainFrame && errorCode !== -3`） | 低 | 为阶段 1 的 `settle()` 打底（V1.2 §2.5、§5.2） |
| F9 | Cookie 只在值变化时写 | `0A-02` 2.4；`index.js:862-874`（每次注入对 payload 三项重写 Cookie） | 低 | 与 F4 同批可做 |
| F10 | `Ctrl+Shift+Delete` 排除打印预览窗口并判窗口有效性 | `0A-02` 4.6；`index.js:1204-1206`（`BrowserWindow.getAllWindows().forEach(w => w.webContents.reload())`，未排除预览窗口、未判 `isDestroyed()`）；预览窗口 `index.js:551-679`（`createPrintPreviewWindow` 无类型标记） | 低 | 需先确定预览窗口的可识别方式（如按窗口引用/URL 特征） |

## 2. 明确不做

- **Cookie 预写入**：无消费者，不做（Web 端读 `mac`/`stationId` 的 8 处全部读 localStorage，`document.cookie` 无相关读取；登录页提交时才读 `login/index.tsx:283`；见 `0A-02` 5 节）。
- **调整 `backgroundThrottling`、全屏顺序、GPU 启动参数**：拿到 A/B 实测数据前不动（V1.2 §七；方案 Q1）。
- **加载调度改造**（副屏队列、并发/间隔）：属阶段 1，须在 0B 与重新采集「修复后、未改调度」基线后单独批准（方案 §11）。

## 3. 验收口径（引用 V1.2 Stage 0B 验收）

Stage 0B 完成后应满足（V1.2 §四 Stage 0B 验收）：

- 不存在错误页面被误判为登录成功。
- 不存在单窗口失败清理全局 localStorage。
- 不存在销毁窗口后的异步操作异常。
- 站点配置读取次数明显减少。
- Cookie 和 localStorage 的值一致。
- 原有登录、登出、组态图显示功能正常。

完成后重新采集性能数据，形成修复后基线（V1.2 §四）；Stage 2 对比测试时单独保留「修复后、未改调度」基线组（V1.2 §6.1）。

## 4. 顺序与依赖

1. **web-selective-refresh 批 3（C6–C8）**：按方案 Q2 排在本任务 0B 之前实施；F7 与其同处一处，排在批 3 之后。
2. **批 2 `[ScreenPerf]` 诊断日志**：单独批准；批 1 报告审查通过后放行（方案 §11）。
3. **Stage 0B（F1–F10）**：批 2 现场数据到位 + 批 3 已合并 + 用户单独批准后定稿与实施。
4. **Stage 1**：0B 完成并重新采集「修复后、未改调度」基线后，独立审查批准（V1.2 §五）。
5. F7、F8 的最终形态需与阶段 1 的 `settle()` 导航任务模型保持一致，避免 0B 与阶段 1 重复返工。

## 5. 未解决问题

- F2 是否可安全删除重试分支取决于现场是否出现过 `[localStorage] 已清理本地存储，刷新页面重试` 与「启动时网络晚于应用就绪」（现场问题 5）。
- F1/F8 中主框架失败后的注入抑制需要「每窗口最近一次主框架 `did-fail-load`」状态；状态清理时机待 0B 定稿时明确。
- 全部 F1–F10 的代码改动、验收与回滚不在本批；需 0B 单独批准后实施，且批 2/0B 涉及 `index.js` 大文件必走 `/review`（方案 §5）。
