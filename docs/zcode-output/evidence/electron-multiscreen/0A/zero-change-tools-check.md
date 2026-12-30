# §4.4 本机零改动工具验证结论

- 任务 / 批次：electron-multiscreen-perf / Stage 0A 批 1（方案 §4.4）
- Electron 仓库：`web-electron-app-main` 分支 `master`，commit `401e9c2`（任务分支 `feat/electron-multiscreen-perf`）
- Web 参考：`mainPlatform` 分支 `tianjin`，commit `5c425aa74`（只读参考，本任务零改动）
- 运行时：Electron 45.8.2 / Chromium 156.0.8078.159 / Node 24.24.0（见 `electron-versions.txt`）
- 主机：Windows 10.0.19045 x64，4 逻辑核；本机 WebGL renderer 实测为 `ANGLE (NVIDIA, NVIDIA GeForce GT 710 ... Direct3D11 ..., D3D11)`（仅本机环境，不代表现场）
- 日期：2026-12-30
- 运行方式：所有探针放在仓库外临时目录（`%TEMP%\zcode-electron-multiscreen-0a\`），用
  `env -u ELECTRON_RUN_AS_NODE "<repo>\node_modules\electron\dist\electron.exe" "<script>" --user-data-dir=<临时目录>`
  启动；不修改仓库任何业务文件，不访问 `10.140.100.1` / `192.168.1.112` 的任何服务。

| 项 | 验证内容 | 结果 | 必做 | 结论 |
| --- | --- | --- | --- | --- |
| T1 | `--enable-logging=file --log-file=<路径>` 能否捕获主进程 `console.log` | **不能**（只能捕获渲染进程 console） | 是 | 现场不能用它零改动拿到主进程 `[Screen]` 日志 |
| T2 | 业务窗口 `window.open('chrome://gpu')` 能否打开 | **不能**（Chromium 拦截，返回 null） | 是 | 现场 GPU 状态入口改用 F12 + DevTools Console 片段 |
| T3 | 附录 A 采样脚本本机可用性与 `CookedValue` 量纲 | **可用**，但 GPU 计数器集选择有缺陷、GPU 采集耗时约 1.5s/次 | 是 | 用修正版脚本（`0A-07` 附录）；`CookedValue` 为每引擎百分比 |
| T4 | 真实 `index.js` 端到端复现 P0 链 | **未执行**（可选；执行前需用户确认） | 否 | 留待用户确认后单独执行 |

## T1 `--enable-logging=file --log-file` 与主进程 `console.log`

### 方法

- 探针 1（仅主进程）：`probe-t1.js` 在启动前与 `app.whenReady()` 后分别执行 `console.log` / `console.warn` / `console.error`，各带自加的 ISO 时间戳。命令：
  `electron.exe --enable-logging=file --log-file=<temp>\t1-chrome.log --user-data-dir=<temp> probe-t1.js > <temp>\t1-stdout.log 2>&1`
- 探针 2（主进程 + 渲染进程）：`probe-t1b.js` 额外加载页面并在渲染进程执行 `console.log` / `console.warn`，同时用 `webContents.on('console-message')` 在主线记录。分别用三种开关运行：
  - `--enable-logging=file --log-file=<temp>\t1b-file.log`
  - `--enable-logging --log-file=<temp>\t1b-file2.log`
  - `--enable-logging=file --v=1 --log-file=<temp>\t1b-file3.log`

### 结果

- 探针 1：退出码 0；`t1-chrome.log` **0 字节**；`t1-stdout.log` 含全部 5 行主进程输出（`[Screen] T1-probe main console.log at ...`、`[Screen] T1-probe app-ready ...`、`[配置] T1-probe console.warn ...`、`[加载失败] T1-probe console.error ...`、`[Screen] T1-probe done`）。主进程输出本身没有 Electron 添加的时间戳。
- 探针 2 三种开关的主进程输出都只出现在 stdout 重定向文件（17 行，含 `webContents` 的 `console-message` 事件记录）；日志文件中只有**渲染进程**的 `INFO:CONSOLE` 行，带 Chromium 时间戳前缀，例如：
  `[14372:1230/230732.884:INFO:CONSOLE:1] "[Screen] T1b renderer console.log", source:  (1)`
  - `--enable-logging=file`：日志文件 644 字节（渲染进程 2 条 `[Screen]` console + Electron 安全警告）。
  - `--enable-logging`：同样 644 字节，内容同上。
  - `--enable-logging=file --v=1`：160,627 字节（Chromium verbose 日志），但应用层 console 仍只有渲染进程进入文件，主进程 4 行仍只在 stdout。

### 结论与现场含义

- 【已核实】`--enable-logging=file --log-file`（以及 `--enable-logging`）**不会**把主进程 `console.log/warn/error` 写入日志文件；只写渲染进程 console（带 `[pid:MMDD/HHMMSS.mmm:INFO:CONSOLE:line]` 形式时间戳）。
- 【已核实】`index.js` 现有的 `[Screen]`、`[配置]`、`[加载失败]`、`[inject]`、`[localStorage]` 等日志都是主进程 `console.*`（例：`index.js:820`、`:835`、`:1000`、`:1033`、`:926`）。
- 现场含义：
  - 不能用 `--log-file` 零改动拿到现有 `[Screen]` 日志的时间线。
  - 替代 A（可用性有限）：从命令行启动安装包并重定向 stdout/stderr。本机用 `electron.exe` 经 shell 重定向验证可捕获主进程 log；**打包后的 GUI exe 未在本机实测**，需现场先试一次。且这些日志本身无时间戳，只能按行顺序人工估计先后。
  - 替代 B（推荐）：等批 2 的 `[ScreenPerf]` 落盘日志（含 ISO 毫秒时间戳与距应用就绪毫秒数，设计见 `0A-05`）。
  - 附带：渲染进程页面 console 可通过 `--log-file` 零改动捕获（带时间戳），可辅助看页面报错/警告，但不包含主进程导航事件。

## T2 `window.open('chrome://gpu')`

### 方法

- 探针 `probe-t2.js`：隐藏窗口加载本地回环 http 页面，`setWindowOpenHandler` 返回 `{ action: 'allow' }` 并监听 `did-create-window`，然后 `executeJavaScript("window.open('chrome://gpu')")`。
- 探针 `probe-t2b.js`：同样的本地回环 http 页面 + 可见窗口（500×400）+ 渲染进程 `console-message` 记录；依次尝试 `window.open('chrome://gpu')`、`window.open('chrome://gpu/', '_blank', 'width=800,height=600')`、再次 `window.open('chrome://gpu')` 并尝试读取返回窗口的 `document.URL`。

### 结果

- 探针 1：`executeJavaScript` 返回 `{"opened":false}`；`setWindowOpenHandler`、`did-create-window` 均未触发（日志只有 `electron 45.8.2 chromium 156.0.8078.159`、`main loaded url=...`、`DONE`）。
- 探针 2：三次调用返回值均为 `opened:false`；每次渲染进程控制台都出现 level 3 消息：
  `Not allowed to load local resource: chrome://gpu/`
  没有任何子窗口创建（`setWindowOpenHandler` / `did-create-window` 均未触发）。

### 结论与现场含义

- 【已核实】在业务窗口（http 页面）里 `window.open('chrome://gpu')` 被 Chromium 拦截（`Not allowed to load local resource`），返回 `null`，不能作为 GPU 状态入口。
- 现场零改动获取 GPU 状态：按 `F12` 或 `Ctrl+Shift+I` 打开 DevTools（`index.js:949-959` 已注册，detached 模式），在 Console 执行 WebGL renderer 片段（见 `0A-05`）；或等批 2 的 `app.getGPUFeatureStatus()` / `app.getGPUInfo('basic')` 落盘日志。

## T3 附录 A 采样脚本与 `CookedValue` 量纲

### 方法

- 将方案附录 A 的 `sample-metro-perf.ps1` 草案逐字复制到临时目录，以 `-ProcName electron`（源码运行进程名）运行：
  `powershell -ExecutionPolicy Bypass -File sample-metro-perf.ps1 -ProcName electron -Seconds 5 -Out <temp>\t3-sample.csv`
- 探针进程：`probe-t3-keepalive.js`（隐藏窗口 + 本地回环页 + WebGL 探针，保持 20s）；`probe-t3b.js` / `probe-t3c-burn.js`（主进程持续烧约 60% 单核 12–14s，用于验证 CPU 列）。
- 另跑 `probe-t3-detail.ps1` 记录各部分耗时、GPU 计数器集/路径/实例名与 `CookedValue`，以及修正版脚本 `sample-metro-perf-fixed.ps1`（选择含利用率路径的 GPU 计数器集 + 每 `-GpuEverySeconds` 秒采一次 GPU）。

### 结果

1. **脚本可运行**：退出码 0，CSV 表头为 `time,pid,type,cpu_pct_of_machine,working_set_mb,gpu_engine_pct`；进程类型识别正确（`browser` / `renderer` / `utility` / `gpu-process`，按命令行 `--type=`）；`working_set_mb` 有值（例：browser 101、renderer 65、gpu-process 78、utility 50，单位 MB）。
2. **GPU 列缺陷（草案原样运行时恒为空）**：本机 `Get-Counter -ListSet '*GPU*' | Select-Object -First 1` 返回 `GPU Local Adapter Memory`（首个集合，仅有 `\GPU Local Adapter Memory(*)\Local Usage` 路径），按 `*Utilization*` / `*利用*` 过滤后 `$gpuPaths` 为空 → `gpu_engine_pct` 列恒为空。
   - 本机计数器集顺序：`GPU Local Adapter Memory | GPU Engine | GPU Adapter Memory | GPU Process Memory | GPU Non Local Adapter Memory`。
   - 正确选择：挑 `Paths` 中存在 `*Utilization*` 或 `*利用*` 的集合 → 本机为 `GPU Engine`，路径 `\GPU Engine(*)\Utilization Percentage`。
   - 实例名形如 `pid_<pid>_luid_0x00000000_0x0001057e_phys_0_eng_<n>_engtype_<type>`，附录 A 的 `pid_(\d+)_` 正则可匹配；本机一次采样 255 个实例。
   - `CookedValue` 量纲：**每个引擎实例的利用率百分比（0–100）**。空闲桌面实测 0–8.8（单 pid 多引擎求和最大 8.8）。【推断】多引擎同时繁忙时按实例求和可能超过 100；报告该列时应注明「按 pid 对引擎实例求和」。
3. **采样耗时**：
   - `Get-Counter -ListSet '*GPU*'` 脚本启动时一次，约 1.58s。
   - `Get-Process -Name electron`：4–72ms。
   - 首次每 pid 调用 `Get-CimInstance Win32_Process` 取 CommandLine 约 0.73s（4 个进程合计）。
   - `Get-Counter` 采 `GPU Engine` 一次约 1.44–1.56s（255 实例）→ 启用 GPU 列的轮次周期约 2.5s，无法保持 1s。
   - 草案未采 GPU 时轮次间隔约 1.02–1.15s（`23:09:39.308 → 40.329 → 41.346 → 42.402`；`23:10:08.144 → 09.282 → 10.340 → 11.398`）。
   - 修正版把 GPU 采样降到每 `-GpuEverySeconds`（默认 5s）一次，实测 GPU 列有数值、普通轮次恢复 ~1s；GPU 轮次约 3.5s。
4. **CPU 百分比量纲验证**：主进程烧约 60% 单核 14s 时，browser 行 `cpu_pct_of_machine` = 5.6 → 10.3 → 11.1 → 12.2（`23:10:05–11`，4 逻辑核；修正版另一轮为 3.6 → 10.9 → 12.8 → 13.0）。与公式 `(ΔCPU秒 / Δ秒) × 100 / ProcessorCount` 一致，是**占整机百分比**（分母为逻辑核数）。首行没有前一采样值故为空；首轮间隔偏长（实测 2.23s，含首次 CommandLine 查询），其后稳定 ~1.04s。
5. **PowerShell 5.1 编码**：无 BOM 的 UTF-8 `.ps1` 在 Windows PowerShell 5.1 下会把中文按 ANSI 误读，含中文正则 `'*利用*'` 时可能报 `UnexpectedToken` 解析错误；本机修正版加 UTF-8 BOM 后解析通过并运行正常。现场保存/分发脚本请用 **UTF-8 with BOM**（或用 PowerShell 7 运行）。附录 A 原稿在本机恰好可解析，但同样建议带 BOM。
6. **进程名**：默认 `-ProcName 'Tianjin Metro'` 对应 `package.json` 的 `productName`（`package.json:22`）与 `index.js:298` 的 `APP_NAME`；本机未启动打包应用，未实测该进程名，全部验证以 `-ProcName electron` 完成。

### 结论与现场含义

- 【已核实】附录 A 的 CPU/内存/进程类型逻辑可用，`cpu_pct_of_machine` 为整机百分比；但 GPU 列需按上述方式选择计数器集并降低采集频率，否则：① GPU 列恒空；② 1s 周期保不住。
- 修正版脚本见 `0A-07` 附录；使用时须保存为 UTF-8 with BOM，且现场首轮先确认 `-ProcName` 与进程名一致（任务管理器中查看打包进程名）。

## T4 真实 `index.js` 端到端复现 P0 链（未执行）

- 结果：**未执行**。方案 §4.4 标注为可选，且会拉起主窗口全屏约 10 秒，**执行前需先问用户**；本批不执行，待用户确认后可单独执行。
- 预期路径（【已核实】，由代码与探针推导）：`METRO_DEV=1` 且本机 8001 无监听 → `loadURL` 失败 → 错误页触发 `did-finish-load` → `injectClientData` → `executeJavaScript` 返回 `ok=false` → `writeRetryCount < 1` → `session.defaultSession.clearStorageData({ storages: ['localstorage'] })`（`index.js:922-930`）→ 日志出现 `[localStorage] 已清理本地存储，刷新页面重试（第 1 次）`（`index.js:926`）→ `win.webContents.reload()`（`index.js:927`）。探针证据：`probe-navigation-events-45.8.2.log` 第 30–39 行（启动失败事件序列）与第 50–52 行（错误页上执行脚本 `ok=false`）。
- 若后续执行：必须使用隔离的临时 `--user-data-dir`，避免触碰真实用户目录。
