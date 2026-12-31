# 0A-05 GPU、CPU、内存和 Renderer 诊断方案（交付物 5）

- 任务：electron-multiscreen-perf / Stage 0A 批 1
- Electron 仓库：`web-electron-app-main` 分支 `master`，commit `401e9c2`（`401e9c2565b3d074b316b5e27131dc3a82804718`）
- Web 仓库（只读参考）：`mainPlatform` 分支 `tianjin`，commit `5c425aa74`
- 运行时：Electron 45.8.2 / Chromium 156.0.8078.159 / Node 24.24.0
- 日期：2026-12-30
- 修订：2026-12-31（0A-r1，按独立审查意见修订，逐条见文内「2026-12-31 修订」标记；已核实事实与行号未改写）
- 基点说明：Electron `master` 已前移至 `6e77902`（`electron-dev-url-env` 合并），本报告行号仍指 `401e9c2`，换算规则见 `electron-multiscreen-0b-plan.md` §3.7
- 证据：`docs/zcode-output/evidence/electron-multiscreen/0A/zero-change-tools-check.md`（T1–T4）、`probe-navigation-events-45.8.2.log`

> 本交付物只设计诊断方案与批 2 日志规格，不修改业务代码（V1.2 §3.8）；批 2 的诊断日志实施需单独批准（V1.2 §九）。

## 1. 目标与原则

- 目标：拿到多屏加载窗口期的资源峰值与稳态占用、GPU 状态（是否软件渲染回退）、Renderer 生命周期异常，以及导航事件时间线。
- 原则：
  1. **零改动优先**：首轮数据用现有界面能力（F12、WebGL renderer 片段、采样脚本）采集，不计入代码改动。
  2. **诊断日志是批 2**：`[ScreenPerf]` 纯日志、不改调度，待批 1 报告审查通过后单独批准。
  3. **数据驱动**：拿到实测数据前不调整 `backgroundThrottling`、不调整全屏顺序、不增删 GPU 参数（V1.2 §七；方案 Q1）。
  4. **诊断开销**：正式基线须记录诊断开销，各对照组使用同一诊断配置（V1.2 §3.7；方案 §4.3）。
  5. **脱敏**：日志与报告不写 Cookie、Token、localStorage 值、MAC；URL 一律去掉查询串（V1.2 §3.7；方案 R5）。

## 2. 诊断能力与 API 可用性（Electron 45.8.2）

依据 `node_modules/electron/electron.d.ts`（Electron 45.8.2）【已核实】：

| API | d.ts 行 | 备注 |
| --- | --- | --- |
| `app.getAppMetrics()` | 1324 | `percentCPUUsage` 是**距上次调用的均值**，首次为 0（1318-1321）→ 必须固定间隔采样 |
| `app.getGPUFeatureStatus()` / `app.getGPUInfo()` | 1361 / 1377 | 后者返回 Promise |
| `app.on('child-process-gone')` | 396 | 含 GPU 进程异常 |
| `webContents.on('render-process-gone')` | 18527 | `reason` 含 `crashed`/`oom`/`killed`/`memory-eviction` 等（22705） |
| `webContents.on('unresponsive' / 'responsive')` | 18605 / 18538 | — |
| `webContents.on('dom-ready')` | 18214 | 仅主框架 |
| `paintWhenInitiallyHidden` | 7145 | `show:false` 时首帧行为相关（5160-5164） |

## 3. 零改动采集方法

### 3.1 GPU 状态

1. 在业务窗口按 `F12`（或 `Ctrl+Shift+I`）打开 detached DevTools——`index.js:949-959` 已注册该快捷键；`index.js:814-815` 注释提醒 DevTools 会显著拖慢渲染，GPU 状态核对单独进行，不混入计时轮。
2. 在 DevTools Console 执行 WebGL renderer 片段（记录输出并截图）：

```js
(() => {
  const c = document.createElement('canvas');
  const gl = c.getContext('webgl');
  if (!gl) return 'no-webgl';
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  return 'renderer=' + gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) +
    ' | vendor=' + gl.getParameter(ext ? ext.UNMASKED_VENDOR_WEBGL : gl.VENDOR);
})()
```

3. 判读：输出字符串含 `SwiftShader`、`llvmpipe`、`Basic Render Driver` 等即软件渲染回退；本机实测为 `ANGLE (NVIDIA, NVIDIA GeForce GT 710 ... Direct3D11 ..., D3D11)`（仅本机，不代表现场）。
4. **`window.open('chrome://gpu')` 不可用**：本机实测业务窗口（http 页面）调用被 Chromium 拦截，渲染进程控制台报 `Not allowed to load local resource: chrome://gpu/`，返回 `null`（`zero-change-tools-check.md` T2）。无地址栏的现场窗口不要依赖该入口。
5. 现有 GPU 启动参数：`ignore-gpu-blocklist`（`index.js:21`）、`enable-gpu-rasterization`（`index.js:22`）；**本批不评估增删**，只在有数据后结合 GPU 状态判定（V1.2 §3.2、§七）。

### 3.2 CPU / 内存

- 零改动：`powershell -ExecutionPolicy Bypass -File sample-metro-perf.ps1 -ProcName "<现场进程名>" -Seconds 180`（修正版脚本见 `0A-07` 附录）。
  - 按进程类型（`--type=`：`browser` / `renderer` / `utility` / `gpu-process`）每秒一行；
  - 列：`time,pid,type,cpu_pct_of_machine,working_set_mb,gpu_engine_pct`；
  - `cpu_pct_of_machine` = 占**整机**百分比（分母为逻辑核数；本机实测验证见 `zero-change-tools-check.md` T3 第 4 条）；
  - GPU 列：`GPU Engine(*)\Utilization Percentage`，按 pid 对引擎实例求和，`CookedValue` 为每引擎百分比（T3 第 2 条）；每 `-GpuEverySeconds` 秒采一次（T3 第 3 条：单次约 1.5s）。
  - **`gpu_engine_pct` 口径【2026-12-31 修订｜P2-8】**：按 PID 对 GPU Engine 利用率求和，每引擎 0–100，合计**可超过 100，不等于整块 GPU 的利用率**；判读宜结合任务管理器 GPU 页、WebGL renderer 字符串（§3.1）与 `app.getGPUFeatureStatus()`（功能状态、非利用率）一起看。
- 备选（无脚本）：任务管理器手动记录各 `Tianjin Metro` 进程的 CPU/内存/GPU（精度较低，仅作对照）。

采样点（V1.2 §3.3）：

- T0 前后各 30s：每 1s 采一次；
- 最后一个副屏完成后：每 30s 采一次，直到人工停止（建议覆盖启动结束 2 分钟后的稳态，用于 H6）；
- 开销约束：异步追加写、单飞队列、不做同步磁盘写（V1.2 §3.3）——零改动脚本是独立进程，满足不阻塞主进程；批 2 主进程日志须用 `fs.promises.appendFile` + 单飞队列。

### 3.3 Renderer 生命周期

- 零改动只可观察现象：白屏、页面崩溃、无响应、错误页、残留窗口；记录发生时刻与屏号（`0A-07` 指标表「异常」行）。
- 批 2 日志事件（见第 5 节）：`render-process-gone`（含 `reason`）、`unresponsive` / `responsive`、`child-process-gone`。

### 3.4 导航时序

- 零改动：`dom-ready` / `did-finish-load` 拿不到（主进程无日志输出到可落盘文件；`--log-file` 不含主进程 `console.log`，见 T1）；只能靠录屏回看人工可见时刻（`0A-07` 指标 T_app / T_main / T_main_hmi / T_ext_k / T_all）。
- 批 2：每窗口导航事件打时间戳（`did-start-navigation`、`did-navigate`、`did-navigate-in-page`、`dom-ready`、`did-finish-load`、`did-fail-load`、`win-created` 等）。

## 4. 指标与采集方式对照表

| 指标 | 零改动采集 | 批 2 日志（§4.3） |
| --- | --- | --- |
| GPU 状态 | DevTools Console 执行 WebGL renderer 片段（第 3.1 节）；或 `window.open('chrome://gpu')`（**实测不可用**，T2） | `app.getGPUFeatureStatus()` 启动时一次；`app.getGPUInfo('basic')`（两者是**功能状态**不是实时利用率【2026-12-31 修订｜P2-8】；利用率仍靠采样脚本，口径见 §3.2） |
| CPU / 内存 | 采样脚本按进程类型每秒一行；或任务管理器手动记录 | `app.getAppMetrics()` 每 1s 一次 |
| Renderer 生命周期 | 现象观察：白屏、「页面崩溃」、无响应 | `render-process-gone`、`unresponsive` / `responsive`、`child-process-gone` |
| 导航时序 | 仅人工可见时间；`dom-ready` / `did-finish-load` 零改动拿不到 | 每窗口导航事件打时间戳 |

## 5. 批 2 诊断日志设计（`[ScreenPerf]`，本批只写规格）

- 标识：`[ScreenPerf]`。
- 落盘：`app.getPath('userData')/logs/screenperf-YYYYMMDD.log`。
- 字段：时间戳（ISO 毫秒 + 距应用就绪的毫秒数）、窗口标识（`main` / `ext-<displayId>` / `preview`）、显示器 id、导航任务 id、事件类型。
- 事件：`app-ready`、`win-created`、`did-start-navigation`、`did-navigate`、`did-navigate-in-page`、`dom-ready`、`did-finish-load`、`did-fail-load`（含 `isMainFrame`、错误码）、`inject-start/skip/done`、`expand-start/end`、`logout`、`render-process-gone`、`unresponsive`、`responsive`、`child-process-gone`、`gpu-status`、`metrics`。
- `metrics` 行：启动窗口期每 1s（T0 前后各 30s），之后每 30s；内容为按进程类型汇总的 CPU 均值与工作集。
- **【2026-12-31 修订｜P2-8】**`gpu-status` 行记录 `app.getGPUFeatureStatus()` / `app.getGPUInfo('basic')` 的 **GPU 功能状态**（是否软件渲染回退等），不是实时利用率；利用率数据仍来自独立采样脚本的 `gpu_engine_pct`（口径见 §3.2：每引擎 0–100、按 PID 求和可超 100）。
- 脱敏：URL 一律去掉查询串；不写 Cookie、Token、localStorage 值、MAC。
- 写入：`fs.promises.appendFile` + 单飞队列；按天轮转，保留 7 天，启动时清理。
- 开销：正式基线须记录诊断开销，各对照组使用同一诊断配置（V1.2 §3.7）。
- 批 2 的代码改动、验收与回滚在该批单独批准后定稿；批 2 必走 `/review`（改 `index.js` 1230 行大文件）。

## 6. 本机零改动验证摘要（T3 实测）

- 附录 A 采样脚本可运行（`-ProcName electron`）：CSV 表头/进程类型/内存列正常；`cpu_pct_of_machine` 为整机百分比（4 逻辑核实测：烧约 60% 单核时 browser 行 5.6 → 10.3 → 11.1 → 12.2；修正版另一轮 3.6 → 10.9 → 12.8 → 13.0）。
- GPU 列缺陷与修正：`Get-Counter -ListSet '*GPU*' | Select-Object -First 1` 取到 `GPU Local Adapter Memory`（无 Utilization 路径）导致 GPU 列恒空；改为选择含 `*Utilization*`/`*利用*` 路径的集合（本机 `GPU Engine`，路径 `\GPU Engine(*)\Utilization Percentage`，实例名 `pid_<pid>_luid_..._engtype_...`，`pid_(\d+)_` 可匹配），一次采样 255 实例、耗时约 1.44–1.56s。
- `CookedValue` 量纲：每引擎利用率百分比（0–100）；空闲桌面实测 0–8.8。按 pid 对引擎实例求和。**【2026-12-31 修订｜P2-8】口径说明**：一个 PID 的多引擎合计可超过 100，该列**不等于整块 GPU 的利用率**；判读应结合任务管理器 GPU 页、WebGL renderer 字符串与 `getGPUFeatureStatus()` 功能状态一起看（对应 0A-04 H2 的软件渲染核对）。
- 采样周期：不采 GPU 时约 1.02–1.15s；采 GPU 的轮次约 2.5s；修正版每 `-GpuEverySeconds`（默认 5s）采一次 GPU，GPU 轮次约 3.5s。
- PowerShell 5.1 需 UTF-8 with BOM 保存含中文正则的脚本（否则可能 `UnexpectedToken`）；详见 `zero-change-tools-check.md` T3。

## 7. Renderer 状态区分判据

| 现象/状态 | 判据（零改动） | 判据（批 2 日志） |
| --- | --- | --- |
| 页面加载慢 | 录屏可见时间晚；Network 仍在传输/等待；采样脚本 CPU/GPU/网络有活动；窗口最终正常显示 | `did-start-navigation` → `dom-ready` → `did-finish-load` 间隔长；`metrics` 显示加载期 CPU/内存峰值；无 `render-process-gone` |
| Renderer 卡死 | 页面无响应、操作无反应；`unresponsive` 现象可观察（零改动看不到事件本身） | `unresponsive` 事件（`electron.d.ts:18605`）随后是否 `responsive`（`:18538`） |
| Renderer 崩溃 | 白屏/「页面崩溃」提示 | `render-process-gone`（`electron.d.ts:18527`）的 `reason`（`:22705`，如 `crashed`/`oom`/`killed`） |
| 内存不足 | 系统内存紧张/任务管理器内存接近上限 | `metrics` 工作集峰值 + `render-process-gone` 的 `oom` + `child-process-gone`（`:396`） |
| GPU 软件渲染 | WebGL renderer 字符串回退标记（第 3.1 节） | `gpu-status` 行（`app.getGPUFeatureStatus()` / `getGPUInfo('basic')`） |
| 页面正常但业务接口未完成 | 导航完成但组态图空白/数据未出；Network 有慢接口或等待中请求 | `did-finish-load` 已到但业务接口/组态图渲染仍在进行（结合 `0A-06` Network 与录屏；批 2 日志不记录业务接口） |

- 注：V1.2 §3.1 明确「不能将 `did-finish-load` 直接视为业务就绪」；业务就绪仍需录屏可见时间 + Network 数据判断。

## 8. 未解决问题

- 批 2 `[ScreenPerf]` 尚未批准；其代码改动、验收与回滚待单独定稿。
- 现场安装包版本、GPU 型号/驱动、是否虚拟机未知；若现场仍为 Electron 39.x，`0A-02` 两条探针结论需现场版本复测（方案 R2）。
- `paintWhenInitiallyHidden` 仅在后续阶段采用 `show:false` 时才需要实测（`electron.d.ts:7145`、`:5160-5164`）；本批不调整窗口显示方式。
- 零改动采样脚本的 GPU 列在 1s 周期与 2.5s 周期之间存在取舍，现场按 `0A-07` 修正版（每 5s 采 GPU）执行；如现场需要更高精度 GPU 曲线，再考虑单独高频采集或批 2 日志。
- T4（真实 `index.js` 端到端复现 P0 链）未执行，待用户确认后单独执行。
