# 0A-07 原始性能基线测试方案（交付物 7，含现场零改动采集手册）

- 任务：electron-multiscreen-perf / Stage 0A 批 1
- Electron 仓库：`web-electron-app-main` 分支 `master`，commit `401e9c2`（`401e9c2565b3d074b316b5e27131dc3a82804718`）
- Web 仓库（只读参考）：`mainPlatform` 分支 `tianjin`，commit `5c425aa74`
- 运行时：Electron 45.8.2 / Chromium 156.0.8078.159 / Node 24.24.0
- 日期：2026-12-30
- 修订：2026-12-31（0A-r1，按独立审查意见修订，逐条见文内「2026-12-31 修订」标记；已核实事实与行号未改写）
- 基点说明：Electron `master` 已前移至 `6e77902`（`electron-dev-url-env` 合并），本报告行号仍指 `401e9c2`，换算规则见 `electron-multiscreen-0b-plan.md` §3.7
- 证据：`docs/zcode-output/evidence/electron-multiscreen/0A/zero-change-tools-check.md`（T1–T4）

> 本方案供现场人工执行（`0A-README` 的 M1–M6）。本批不执行现场采集，不修改代码，不修改任何现场配置。

## 1. 目的

拿到 V1.2 §6.1 的 **A 组（原始版本）** 基线，外加**单屏对照**与**冷/热缓存**，各 3 轮取中位数（方案 §4.2 D7）。

- 记录对象：主屏业务页面可见时间、主屏交互、副屏业务可见时间、资源峰值、Renderer 异常、窗口切换响应（V1.2 §6.2）。
- 零改动拿不到 `dom-ready` / `did-finish-load`（T1：`--enable-logfile` 不收主进程日志；见 `zero-change-tools-check.md`），这两项留给批 2；本方案所有指标均为人工可观测。

## 2. 测量条件

- 现场机、**非远程桌面**（RDP 会改变 GPU 路径；`index.js:814-815`；方案 R3）。
- 真实多屏（实际显示器数量与现场一致），主屏使用现场默认屏。
- 同一账号与数据量、相近的服务端负载。
- 计时轮**不开 DevTools**；带 DevTools/Network 的采集单独一轮，不计入计时（`0A-06`）。
- 每轮之间间隔至少 1 分钟。

## 3. 环境记录表（现场填写）

| 项 | 记录 |
| --- | --- |
| 机型 | |
| CPU | |
| 内存 | |
| 显卡与驱动 | |
| 显示器数量与分辨率 | |
| 操作系统 | |
| 安装包版本与 Electron 版本 | （期望 1.1.0 / Electron 45.8.2；现场以实际为准，若为 39.x 需注明） |
| `iscs.ini`（脱敏） | protocol / host / port / path、multiScreen、width、height、fullscreen、clearCacheOnStartup；**projectId 写 `<已脱敏>`** |
| 网络环境 | |
| 测量日期与执行人 | |

- `iscs.ini` 路径：Windows 为 `C:\Metrolic\iscs.ini`（`index.js:42-44`）。

## 4. 轮次

1. **冷缓存**：按全局快捷键 `CommandOrControl+Shift+Delete`（`index.js:1199-1209`，调用 `clearCache()` `index.js:355-393`，会清 HTTP 缓存、CacheStorage/ServiceWorker/文件系统以及 Cookie）→ 关闭应用 → 启动 → 登录。
2. **热缓存**：不清缓存，重启应用 → 登录。
3. **单屏对照**：【2026-12-31 修订｜P1-5】**修改前完整备份** `C:\Metrolic\iscs.ini` → **只改 `multiScreen` 一个字段**（现场原值 → `false`）→ 热缓存 → 登录 → 测完**从备份恢复原始值**（不写死 `true`——现场原值以备份为准，若原值本非 `true` 或键缺失，按备份还原）→ 恢复后与备份逐行比对，确认 protocol/host/port/path、width/height/fullscreen、clearCacheOnStartup 等其他字段未变。
   - `multiScreen=false` 时 `createWindowOnScreen` 只保留主窗口并提前返回（`index.js:1012-1015`）。
4. 三组各 3 轮，取中位数（V1.2 §6.1）。

## 5. 计时方法

- 录屏：Windows `Win+G` 或手机拍屏；从启动应用开始录到所有屏组态图可见（可多看 3–5 秒）。
- 回看逐帧计时；计时轮不开 DevTools（`index.js:814-815`）。
- 每轮之间间隔至少 1 分钟；记录任何异常（白屏、错误页、残留窗口、无响应）及发生时刻与屏号。

## 6. 指标（零改动可观测）

| 代号 | 含义 |
| --- | --- |
| T_app | 启动到登录页可见 |
| T_login_click | 点击登录的那一帧；零改动录屏可逐帧直接记录【2026-12-31 修订｜P1-4】 |
| T0 | 主屏登录成功、开始离开登录页进入业务页面的时刻（V1.2 §3.1）。来源标注：精确值待批 2 `[ScreenPerf]` 日志；零改动轮次只能取 T_login_click 之后最近的路由切换帧近似，记录时须注明「近似」，不得与 T_login_click 混用【2026-12-31 修订｜P1-4】 |
| T_main | 主屏业务布局可见 |
| T_main_hmi | 主屏组态图可见 |
| T_ext_k | 第 k 块副屏组态图可见 |
| T_all | 最后一块副屏组态图可见 |
| 卡顿 | 主屏登录后是否明显卡顿或无响应（是/否 + 时长） |
| 切换 | 主屏操作、切换组态图是否有延迟（主观 + 秒表） |
| 异常 | 白屏、崩溃、错误页、残留窗口（有则记时间与屏号） |

- 零改动拿不到 `dom-ready` / `did-finish-load`，这两项留给批 2（`0A-05` 第 5 节）。
- 业务接口完成时间与组态图可见时间分开记录（V1.2 §3.1）；「组态图可见」以人工看到画面为准。

## 7. 现场零改动采集手册

### 7.1 一轮完整采集顺序

1. 确认环境记录表（第 3 节）已填。
2. 按第 4 节准备缓存状态（冷/热/单屏）。
3. 启动采样脚本（第 7.4 节，建议 `-Seconds 180`；脚本与日志存放目录先建好）。
4. 启动录屏（`Win+G`），启动应用，登录。
5. 所有屏组态图可见后继续录 5 秒；等待到启动结束 2 分钟后再停止采样（稳态，对应 `0A-04` H6）。
6. 停止录屏与采样，登记本轮指标（第 8 节模板）。

### 7.2 现有 `[Screen]` 日志（T1 结论）

- **不能**用 `--enable-logging=file --log-file=<路径>` 拿主进程 `[Screen]` 日志：T1 实测该开关只把渲染进程 console 写入日志文件（带 `[pid:MMDD/HHMMSS.mmm:INFO:CONSOLE:line]` 时间戳），主进程 `console.log/warn/error` 只写 stdout/stderr（`zero-change-tools-check.md` T1）。
- 如需现有主进程日志：从命令行启动安装包并重定向 stdout/stderr，例如（路径以现场实际安装目录为准）：
  `"<安装目录>\Tianjin Metro.exe" > "D:\metro-run.log" 2>&1`
  - 本机仅用 `electron.exe` 验证了重定向可捕获主进程日志；**打包后的 GUI exe 未在本机实测**，现场先试一次。
  - 现有主进程日志本身**没有时间戳**（如 `index.js:1000` 的 `[Screen] 主显示器...`），只能按行顺序参考。
- 推荐直接等批 2 的 `[ScreenPerf]` 日志（时间戳 + 事件，规格见 `0A-05` 第 5 节）。
- 现场检查 H7 时可搜索日志关键词：`已清理本地存储，刷新页面重试`（`index.js:926`）。

### 7.3 GPU 状态（零改动）

1. 在任一业务窗口按 `F12`（`index.js:949-959`，detached DevTools）。
2. 在 Console 执行 `0A-05` 第 3.1 节的 WebGL renderer 片段，记录输出并截图。
3. 判读：含 `SwiftShader` / `llvmpipe` / `Basic Render Driver` 即软件渲染回退。
4. 不要使用 `window.open('chrome://gpu')`：T2 实测被 Chromium 拦截（`Not allowed to load local resource`），打不开。

### 7.4 CPU / 内存 / GPU 采样脚本（按 T3 实测修正版）

保存为 `sample-metro-perf.ps1`，**必须用 UTF-8 with BOM 编码保存**（Windows PowerShell 5.1 对无 BOM UTF-8 中文会误读，T3 第 5 条）。用法：

```powershell
powershell -ExecutionPolicy Bypass -File sample-metro-perf.ps1 -ProcName "Tianjin Metro" -Seconds 180 -Out "$env:USERPROFILE\Desktop\metro-perf.csv"
```

- 现场先确认进程名（任务管理器）；默认 `Tianjin Metro` 对应 `package.json:22` 的 `productName` 与 `index.js:298` 的 `APP_NAME`；本机验证用 `-ProcName electron`。
- 与方案附录 A 草案的差异（均来自 T3 实测）：
  1. GPU 计数器集改为「Paths 中存在 `*Utilization*` 或 `*利用*` 路径」的集合（草案取 `Get-Counter -ListSet '*GPU*' | Select-Object -First 1`，本机取到 `GPU Local Adapter Memory` 导致 GPU 列恒空）；
  2. 新增 `-GpuEverySeconds`（默认 5 秒）降低 GPU 采集频率（单次 `Get-Counter` 约 1.5 秒，否则 1s 周期无法维持）；
  3. 其余逻辑与草案一致。
- `gpu_engine_pct` 口径【2026-12-31 修订｜P2-8】：按 PID 对 GPU Engine 利用率（`Utilization Percentage`）求和，每引擎 0–100，合计**可超过 100，不等于整块 GPU 的利用率**；判读结合任务管理器 GPU 页、WebGL renderer 字符串（`0A-05` §3.1）与 `getGPUFeatureStatus()` 功能状态一起看（脚本本身不改，Q8）。`cpu_pct_of_machine` 为占整机百分比（分母为逻辑核数，T3 实测验证）。

```powershell
# sample-metro-perf.ps1 —— 每秒记录各进程的 CPU / 内存 / GPU 占用，输出 CSV
# 用法：powershell -ExecutionPolicy Bypass -File sample-metro-perf.ps1 -Seconds 180
param(
  [string]$ProcName = 'Tianjin Metro',   # 安装包进程名；源码运行时改为 electron
  [int]$Seconds = 180,
  [string]$Out = "$env:USERPROFILE\Desktop\metro-perf.csv",
  [int]$GpuEverySeconds = 5              # GPU 计数器单次约 1.5s，按间隔抽取，避免拖垮 1s CPU 采样
)
$ErrorActionPreference = 'SilentlyContinue'
$cores = [Environment]::ProcessorCount
# 进程类型按命令行里的 --type= 识别；缺省为 browser
function Get-ProcType([int]$ProcessId) {
  $c = (Get-CimInstance Win32_Process -Filter "ProcessId=$ProcessId").CommandLine
  if ($c -match '--type=([a-z-]+)') { return $Matches[1] }
  return 'browser'
}
$types = @{}
# GPU 计数器名随系统语言变化：取第一个含 Utilisation/利用 路径的计数器集
# （实测 Get-Counter -ListSet '*GPU*' 的第一个集合是 GPU Local Adapter Memory，无 Utilization 路径）
$gpuSet = Get-Counter -ListSet '*GPU*' | Where-Object {
  @($_.Paths | Where-Object { $_ -like '*Utilization*' -or $_ -like '*利用*' }).Count -gt 0
} | Select-Object -First 1
$gpuPaths = @()
if ($gpuSet) { $gpuPaths = @($gpuSet.Paths | Where-Object { $_ -like '*Utilization*' -or $_ -like '*利用*' }) }
"time,pid,type,cpu_pct_of_machine,working_set_mb,gpu_engine_pct" | Out-File -Encoding utf8 $Out
$last = @{}
$lastTime = Get-Date
$lastGpuTime = [datetime]::MinValue
$end = (Get-Date).AddSeconds($Seconds)
while ((Get-Date) -lt $end) {
  Start-Sleep -Seconds 1
  $now = Get-Date
  $gpuByPid = @{}
  if ($gpuPaths.Count -gt 0 -and (($now - $lastGpuTime).TotalSeconds -ge $GpuEverySeconds -or $lastGpuTime -eq [datetime]::MinValue)) {
    foreach ($s in (Get-Counter -Counter $gpuPaths).CounterSamples) {
      if ($s.InstanceName -match 'pid_(\d+)_') {
        $p = [int]$Matches[1]
        $gpuByPid[$p] = [double]$gpuByPid[$p] + $s.CookedValue
      }
    }
    $lastGpuTime = Get-Date
  }
  $dt = ($now - $lastTime).TotalSeconds
  $rows = @(Get-Process -Name $ProcName | ForEach-Object {
    $id = $_.Id
    if (-not $types.ContainsKey($id)) { $types[$id] = Get-ProcType $id }
    $pct = ''
    if ($last.ContainsKey($id) -and $dt -gt 0 -and $null -ne $_.CPU) {
      $pct = [math]::Round((($_.CPU - $last[$id]) / $dt) * 100 / $cores, 1)
    }
    if ($null -ne $_.CPU) { $last[$id] = $_.CPU }
    $g = ''
    if ($gpuByPid.ContainsKey($id)) { $g = [math]::Round($gpuByPid[$id], 1) }
    '{0:HH:mm:ss.fff},{1},{2},{3},{4},{5}' -f $now, $id, $types[$id], $pct, [math]::Round($_.WorkingSet64 / 1MB, 0), $g
  })
  $rows | Out-File -Encoding utf8 -Append $Out
  $lastTime = $now
}
Write-Host "done -> $Out"
```

- 采样说明（T3 实测）：首行无前一采样值为空；首次每 pid 查询 CommandLine 约 0.7s，使首轮间隔偏长；不采 GPU 的轮次约 1.02–1.15s，GPU 轮次约 3.5s；脚本启动时 `Get-Counter -ListSet '*GPU*'` 约 1.6s。
- 采样窗口：启动前 30 秒开始；登录前后 30 秒保持每 1 秒；最后一块副屏完成后每 30 秒记录一次（可把脚本拆成两段或用同一脚本延长 `-Seconds` 至覆盖 2 分钟稳态），直到人工停止（V1.2 §3.3）。

### 7.5 交付清单（对应 M1–M6）

| # | 项 | 产出 |
| --- | --- | --- |
| M1 | 环境记录表（第 3 节） | 填好的表 |
| M2 | 冷 / 热 / 单屏对照各 3 轮录屏 | 指标表（T_app … T_all、卡顿、切换、异常） |
| M3 | 带工具的一轮采集（`0A-06`） | 两份脱敏 HAR、Network 截图 |
| M4 | GPU 状态 | WebGL renderer 输出、DevTools 截图 |
| M5 | 采样脚本一轮（第 7.4 节） | CSV |
| M6 | 现场待确认问题清单的答复 | 文字 |

## 8. 记录表模板

### 8.1 基线轮次表（每组 3 轮，填入秒数/记录）

| 组别 | 轮次 | T_app | T_login_click | T0（来源见下注） | T_main | T_main_hmi | T_ext_k（列各屏） | T_all | 卡顿（是/否+时长） | 切换（主观+秒） | 异常 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| A 原始-冷缓存 | 1 | | | | | | | | | | |
| A 原始-冷缓存 | 2 | | | | | | | | | | |
| A 原始-冷缓存 | 3 | | | | | | | | | | |
| A 原始-热缓存 | 1 | | | | | | | | | | |
| A 原始-热缓存 | 2 | | | | | | | | | | |
| A 原始-热缓存 | 3 | | | | | | | | | | |
| 单屏对照-热缓存 | 1 | | | | | | | | | | |
| 单屏对照-热缓存 | 2 | | | | | | | | | | |
| 单屏对照-热缓存 | 3 | | | | | | | | | | |

- 组内三轮取中位数比较（V1.2 §6.1）。
- **【2026-12-31 修订｜P1-4】**`T_login_click`（点击登录的帧）零改动录屏直接可测；T0 精确值待批 2 `[ScreenPerf]` 日志——零改动轮次填「近似值 + 注记（T_login_click 后最近路由切换帧）」，两列不得混填。

### 8.2 资源峰值与稳态（来自采样 CSV）

| 轮次 | CPU 峰值（按类型） | 内存峰值（按类型） | GPU 峰值 | 稳态 CPU/内存（启动后 2min） | 备注 |
| --- | --- | --- | --- | --- | --- |
| | | | | | |

## 9. Stage 2 对比组与验收目标（原样引用，不在本批执行）

V1.2 §6.1 对比组：

| 组别 | 加载策略 |
| --- | --- |
| A | 原始版本，同时启动副屏 |
| B | 并发 1，间隔 500ms |
| C | 并发 1，间隔 1500ms |
| D | 并发 1，间隔 3000ms |
| E | 并发 2 |

- 如果 Stage 0B 已修复确定性 Bug，应单独保留修复后、未改调度的基线组，避免把 Bug 修复收益误算为队列调度收益（V1.2 §6.1）。
- 每组至少测试三轮，使用中位数比较；冷/热缓存分别记录，不能混合比较（V1.2 §6.1）。

V1.2 §6.3 初步验收目标（最终阈值结合原始基线与业务要求确认）：

1. 主屏业务可见时间不得出现明显恶化，建议不超过基线的 10%。
2. 最后副屏业务可见时间原则上不超过基线的 130%。
3. 主屏不得持续无响应。
4. CPU、GPU 和内存峰值不得出现明显恶化。
5. 连续登录、登出 10 次，不得出现重复窗口、残留窗口或旧队列迟到回调。
6. 单个副屏加载失败不得阻塞其他副屏。
7. 切换组态图和切回副屏的响应不得明显变差。
8. 不得出现 Renderer 崩溃、错误页面展开或共享存储被意外清理。

## 10. 现场待确认问题清单（随报告带回）

1. 现场安装包版本是否为 1.1.0（Electron 45.8.2）；测量机是否直连显示器。
2. 显示器数量与分辨率、显卡型号与驱动、是否虚拟机。
3. 每块副屏是否必须显示同一张组态图、是否需要独立操作。
4. 「慢」发生在哪个阶段：启动到登录页、登录后到组态图、还是切换组态图时。
5. 启动时网络是否晚于应用就绪（对应 `0A-04` H7）。
6. 401 跳转目标与 Electron 登录路径是否一致（`0A-06` 第 7 节）。

## 11. 未解决问题与限制

- 零改动拿不到 `dom-ready` / `did-finish-load` / `did-fail-load` 时间线；需批 2 `[ScreenPerf]` 日志（单独批准）。
- 打包后的 GUI exe 主进程 stdout 重定向未在本机实测，需现场先验证；若不可用，现有 `[Screen]` 日志只能靠批 2 替代。
- 单屏对照需要临时修改 `C:\Metrolic\iscs.ini`：修改前完整备份、只改 `multiScreen`、测完**恢复备份中的原始值**（不写死 `true`）、恢复后与备份比对确认其他字段未变【2026-12-31 修订｜P1-5】（本批不执行该修改）。
- T4（真实 `index.js` 端到端复现 P0 链）未执行，待用户确认后单独执行。
- 测量机若为远程桌面，数据只能作功能核对，不得作为验收基线（方案 R3）。
