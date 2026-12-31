// index.js

// ------------------------------------------------------------
// 关闭 Electron 安全警告
// 本应用为受控内网部署，从固定的内网 HTTP 服务器加载页面（协议由 iscs.ini
// 配置，当前为 http）。Electron 在开发态会针对“不安全资源（http://）”
// 与“未设置/含 unsafe-eval 的 Content-Security-Policy”打印安全警告。
// 由于加载的是第三方 Web 应用，无法在此侧完全整改，且打包后本警告本就
// 不再显示，这里通过环境变量统一关闭，保持开发态控制台干净。
// 注意：必须在 require('electron') 之前设置，renderer 进程会继承该变量。
// ------------------------------------------------------------
process.env.ELECTRON_DISABLE_SECURITY_WARNINGS = 'true';

const { app, BrowserWindow, ipcMain, session, globalShortcut, screen } = require('electron');

// ---------------- GPU 硬件加速 ----------------
// 组态图包含大量 SVG/Canvas 渲染。部分环境下 Electron 会命中 Chromium 的 GPU
// 黑名单（老旧驱动/虚拟显卡等）自动回退到软件渲染，表现为切换组态图明显卡顿，
// 而 Chrome 因策略不同仍走硬件加速。这里强制启用 GPU 硬件加速与 GPU 光栅化，
// 使渲染行为与 Chrome 对齐。必须在 app ready 之前设置。
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('enable-gpu-rasterization');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { pathToFileURL } = require('url');
const { parseEnv } = require('util');
// 0B：主框架导航状态机与注入数据/脚本纯逻辑（见 lib/，可脱离 Electron 单测）
const { createNavState, onStartNavigation, onDidNavigate, onFailLoad, isPageFailed, classifyUrl } = require('./lib/nav-state');
const { buildClientPayload, buildInjectScript, planCookieWrites } = require('./lib/client-data');
const { loadIniConfig } = require('./lib/ini-config');

// ============================================================
// 开发环境 React 页面地址
// ------------------------------------------------------------
// 仅在"未打包 且 METRO_DEV=1"时使用（见 getAppConfig），按以下优先级取第一个合法值：
//   1. 系统环境变量 METRO_DEV_URL
//   2. 应用根目录 .env.local 中的 METRO_DEV_URL（本机私有、不入库，模板见 .env.example）
//   3. 下方内置默认地址
// 地址须为 http/https 绝对地址（打印可信来源按该地址的 origin 推导，见 isTrustedPrintOrigin）；
// 非法值打印警告并跳过，全部缺失或非法时回退默认地址。打包产物永不读取上述来源。
// ============================================================
const DEFAULT_DEV_URL =
  "http://localhost:8001/web/screen/index/metroMain/14701e1d-e577-49ba-81b8-10eef8a5afd0";
const DEV_ENV_FILE = path.join(__dirname, '.env.local');

// 读取并解析应用根目录的 .env.local；文件不存在或不可读时返回空对象（视为未配置）
function readDevEnvFile () {
  try {
    return parseEnv(fs.readFileSync(DEV_ENV_FILE, 'utf-8'));
  } catch (error) {
    return {};
  }
}

// 是否为 http/https 绝对地址（不含空白字符）
function isHttpUrl (value) {
  if (/\s/.test(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch (error) {
    return false;
  }
}

// 日志用：去掉查询串与哈希，避免把 URL 里可能带的凭据参数打进日志
function urlForLog (value) {
  return value.replace(/[?#].*$/, '');
}

// 按优先级解析开发地址。结果缓存：窗口加载与打印可信来源判定（isTrustedPrintOrigin）
// 多次取值必须一致，运行中修改 .env.local 不生效，需重启应用
let devUrlCache = null;
function getDevUrl () {
  if (devUrlCache) return devUrlCache;
  const candidates = [
    { source: '环境变量 METRO_DEV_URL', value: process.env.METRO_DEV_URL },
    { source: '.env.local 的 METRO_DEV_URL', value: readDevEnvFile().METRO_DEV_URL }
  ];
  for (const { source, value } of candidates) {
    const candidate = typeof value === 'string' ? value.trim() : '';
    if (!candidate) continue;
    if (isHttpUrl(candidate)) {
      devUrlCache = { url: candidate, source };
      return devUrlCache;
    }
    console.warn(`[开发环境] ${source} 不是合法的 http/https 地址（${urlForLog(candidate)}），已忽略。`);
  }
  devUrlCache = { url: DEFAULT_DEV_URL, source: '内置默认地址' };
  return devUrlCache;
}

// ============================================================
// 配置相关
// ------------------------------------------------------------
// 外部配置文件固定路径（按操作系统区分）：
//   Windows: C:\Metrolic\iscs.ini
//   Linux  : /etc/Metrolic/iscs.ini   （Ubuntu 等）
//   macOS  : /etc/Metrolic/iscs.ini
// 字段缺失或文件不存在时，回退到下方默认 URL，保证应用可正常启动。
// 配置字段：protocol / host / port / path / projectId
// ============================================================
const CONFIG_PATH = process.platform === 'win32'
  ? 'C:\\Metrolic\\iscs.ini'
  : '/etc/Metrolic/iscs.ini';
const DEFAULT_URL = 'http://10.140.100.1:31800/web/metro/login?projectId=29c3abf1-d585-4731-b92f-46f8fed67f75';

// 成功日志按配置版本只打一次（审查 P2）：INI 未变时 loadIniConfig 返回同一冻结对象，
// 仅 INI 变更重新读盘得到新对象时再打一次
let appLoggedConfig = null;

// 读取外部配置并拼接登录页 URL；失败则回退默认 URL
function getAppConfig () {

  if (!app.isPackaged && process.env.METRO_DEV === "1") {
    const devUrl = getDevUrl();
    console.log(`[开发环境] 使用本地 React 页面（来源：${devUrl.source}）：`, urlForLog(devUrl.url));
    return devUrl.url;
  }

  try {
    // F4：INI 读取按文件变化缓存；成功日志按配置版本只打一次（未变文件返回同一冻结对象）
    const { config } = loadIniConfig(CONFIG_PATH);
    if (!config) {
      console.warn(`[配置] 未找到配置文件 ${CONFIG_PATH}，使用默认地址。`);
      return DEFAULT_URL;
    }
    const { protocol, host, port, path: urlPath, projectId } = config;

    // 校验必要字段是否齐全
    const missing = [protocol, host, port, urlPath, projectId].some(
      (v) => v === undefined || v === "",
    );
    if (missing) {
      console.warn("[配置] 配置文件字段不完整，使用默认地址。", config);
      return DEFAULT_URL;
    }

    const url = `${protocol}://${host}:${port}${urlPath}?projectId=${projectId}`;
    if (config !== appLoggedConfig) {
      console.log(`[配置] 已加载配置文件，登录地址：${urlForLog(url)}`);
      appLoggedConfig = config;
    }
    return url;
  } catch (error) {
    console.error("[配置] 读取配置文件失败，使用默认地址。", error);
    return DEFAULT_URL;
  }
}

// ============================================================
// 入口 HTML 预热
// ------------------------------------------------------------
// Nginx 对静态资源不返回 Cache-Control，Chromium 按启发式规则（距上次修改时间的 10%，数小时～
// 数天）直接复用本地缓存的旧入口 HTML，发版后重启应用仍会加载旧版前端。
// loadURL 之前先用 session.fetch(cache: 'reload') 拉一次最新入口并回写 HTTP 缓存：只刷新这一个
// URL 的缓存条目，/hmi/（draw.io）等其余缓存与 Cookie 均不受影响（Electron 39 实测有效）。
// 失败或超时不阻断后续加载，按常规 loadURL 处理。
// ============================================================
const ENTRY_PREWARM_TIMEOUT_MS = 3000;
function prewarmEntry (url) {
  if (!/^https?:/i.test(url)) return Promise.resolve();
  let timer;
  const warm = session.defaultSession
    .fetch(url, { cache: 'reload' })
    .then(res => res.arrayBuffer()) // 读完响应体，确保缓存条目完整写入
    .then(() => console.log(`[入口] 已刷新入口缓存：${urlForLog(url)}`))
    .catch(error => console.warn('[入口] 刷新入口缓存失败，按常规加载：', error.message));
  const timeout = new Promise(resolve => {
    timer = setTimeout(resolve, ENTRY_PREWARM_TIMEOUT_MS);
  });
  return Promise.race([warm, timeout]).then(() => clearTimeout(timer));
}

// 0B F7：监听全部注册完后再加载。先预热入口缓存（prewarmEntry 的唯一调用点），
// 预热结束（成功/超时/失败）后判窗口与 webContents 仍有效再 loadURL。
// loadURL 的 Promise 已带 noop rejection handler（失败由 did-fail-load 记录），
// 不追加 .catch，也不在 finally 中 return 它——返回会让 finally 派生的 Promise
// 在加载失败时成为未处理 rejection（见 0B 方案 §4.4 F7 与 B3 报告偏离说明）。
function startLoad (win, url) {
  prewarmEntry(url).finally(() => {
    if (win.isDestroyed() || win.webContents.isDestroyed()) return;
    win.loadURL(url);
  });
}

// ============================================================
// 本机 MAC 地址
// ------------------------------------------------------------
// 项目本身是 Web 端，无法在浏览器内拿到 MAC，因此由 Electron 主进程
// 获取后写入页面 localStorage（Application），供登录接口直接读取。
// ============================================================
// stationId 未配置时的默认值（0 = 中心）
const DEFAULT_STATION_ID = '0';

// 将 MAC 地址统一格式化为大写、用连字符（-）分隔
// 例：os 返回 "1c:66:6d:90:c8:ea" -> "1C-66-6D-90-C8-EA"（符合后端登录接口要求）
function formatMac (mac) {
  if (!mac) return mac;
  return mac.toUpperCase().replace(/:/g, '-');
}

// 获取本机物理网卡 MAC 地址
// 规则：取第一个非内部、非虚拟的物理网卡 IPv4/IPv6 地址对应的 mac；
//      多个候选时优先按网卡名称匹配物理网卡（以太网/Wi-Fi），匹配不到才取第一个候选
// 结果在进程内缓存（cachedMac）：应用运行期间网卡状态可能变化（VPN 拨号、网卡禁用/
// 启用、Wi-Fi 重连等），若每次页面加载都重新枚举，可能前后选中不同网卡，导致
// “第一次登录正常、退出再登录 MAC 不一致”。缓存后整个会话内 MAC 保持稳定，
// 重启应用才会重新获取（与“重启后恢复正常”的实际表现一致）。
let cachedMac = null;
function getMacAddress () {
  // 已获取过则直接返回缓存（获取失败返回 null 时不缓存，下次调用会重试）
  if (cachedMac !== null) return cachedMac;
  try {
    const interfaces = os.networkInterfaces();
    const virtualPrefix = ['VMware', 'VirtualBox', 'vEthernet', 'vbox', 'docker', 'WSL', 'Tunnel', 'Loopback'];
    // 先收集所有候选网卡
    const candidates = [];
    for (const [name, addrs] of Object.entries(interfaces)) {
      if (!addrs) continue;
      // 排除明显虚拟网卡
      if (virtualPrefix.some(p => name.toLowerCase().includes(p.toLowerCase()))) continue;
      for (const addr of addrs) {
        // 排除内部回环、未启用；取有 mac 且非 00:00:00... 的地址
        if (addr.internal) continue;
        if (!addr.mac || addr.mac === '00:00:00:00:00:00') continue;
        candidates.push({ name, mac: addr.mac });
        break; // 每个网卡只取第一个有效地址
      }
    }
    if (candidates.length > 0) {
      // 多网卡时打印全部候选，便于排查“选错网卡”问题
      if (candidates.length > 1) {
        console.log(`[MAC] 共 ${candidates.length} 个候选网卡：${candidates.map(c => `${c.name}=${formatMac(c.mac)}`).join('，')}`);
      }
      // 优先选物理网卡：
      //   Windows: 名称含 ethernet/以太网/wi-fi/无线/lan
      //   Linux  : 以太网为 eth*/enp*/ens*/eno*/enx*，无线为 wlan*/wlp*/wls*
      const preferred = candidates.find(c =>
        /ethernet|以太网|wi-?fi|无线|^lan|^eth[0-9]|^en[opxs]|^wl[anps]/i.test(c.name));
      const mac = formatMac((preferred || candidates[0]).mac);
      console.log(`[MAC] 命中网卡：${(preferred || candidates[0]).name}，MAC：${mac}（进程内缓存，本会话固定）`);
      cachedMac = mac;
      return mac;
    }
    // 兜底：忽略虚拟网卡过滤，返回任意一个有效 mac
    for (const addrs of Object.values(interfaces)) {
      if (!addrs) continue;
      for (const addr of addrs) {
        if (!addr.internal && addr.mac && addr.mac !== '00:00:00:00:00:00') {
          const mac = formatMac(addr.mac);
          console.log(`[MAC] 兜底获取 MAC：${mac}（进程内缓存，本会话固定）`);
          cachedMac = mac;
          return mac;
        }
      }
    }
    console.warn('[MAC] 未找到有效的物理网卡 MAC 地址');
    return null;
  } catch (error) {
    console.error('[MAC] 获取 MAC 地址失败：', error);
    return null;
  }
}

// 成功日志按配置版本只打一次（审查 P2）：INI 未变时 loadIniConfig 返回同一冻结对象
let stationLoggedConfig = null;

// ============================================================
// 车站配置 stationId
// ------------------------------------------------------------
// 从 C:\Metrolic\iscs.ini 读取，0 为中心，从 1 开始为车站，可为多个。
// 返回字符串数组，例如 ['0'] 或 ['1','2','3']；读取失败回退默认值 ['0']。
// ============================================================
function getStationIds () {
  try {
    // F4：INI 读取按文件变化缓存；成功日志按配置版本只打一次（未变文件返回同一冻结对象）
    const { config } = loadIniConfig(CONFIG_PATH);
    if (!config) {
      console.warn(`[Station] 未找到配置文件 ${CONFIG_PATH}，使用默认值 [${DEFAULT_STATION_ID}]。`);
      return [DEFAULT_STATION_ID];
    }
    const raw = config.stationId;

    if (raw === undefined || raw === '') {
      console.warn(`[Station] 配置文件缺少 stationId 字段，使用默认值 [${DEFAULT_STATION_ID}]。`);
      return [DEFAULT_STATION_ID];
    }

    // 按逗号（中英文均可）分隔，去空格，去重，过滤空值
    const ids = raw.split(/[,，]/)
      .map(s => s.trim())
      .filter(s => s !== '');

    if (ids.length === 0) {
      console.warn('[Station] stationId 解析后为空，使用默认值。');
      return [DEFAULT_STATION_ID];
    }

    if (config !== stationLoggedConfig) {
      console.log(`[Station] 已加载 stationId：${ids.join(',')}`);
      stationLoggedConfig = config;
    }
    return ids;
  } catch (error) {
    console.error('[Station] 读取 stationId 失败，使用默认值。', error);
    return [DEFAULT_STATION_ID];
  }
}

// ============================================================
// 分屏配置 Screen
// ------------------------------------------------------------
// 启动流程：
//   1. 程序只先在主显示器打开"登录页"（getAppConfig 拼接的地址）。
//   2. 主窗口一旦检测到登录成功（URL 离开登录页），即为其余显示器
//      各开一个窗口，直接加载主窗口当前（登录成功跳转后）的地址。
//   3. 所有窗口共用同一 session 的 Cookie，免重复登录、数据只有一份。
// 字段：
//   multiScreen          = 是否开启分屏（多显示器时登录成功后各屏各开窗口）
//   width                = 窗口宽，默认 1920（1080p）
//   height               = 窗口高，默认 1080
//   fullscreen           = true 时占满该显示器，忽略 width/height
// ============================================================
const DEFAULT_SCREEN_CONFIG = {
  multiScreen: true,
  width: 1920,
  height: 1080,
  fullscreen: true
};

function parseBool (value, fallback) {
  if (value === undefined || value === '') return fallback;
  return ['true', '1', 'yes', 'on'].includes(value.toLowerCase());
}

// 成功日志按配置版本只打一次（审查 P2）：INI 未变时 loadIniConfig 返回同一冻结对象；
// 无文件时以 DEFAULT_SCREEN_CONFIG 标记「默认配置版本」（建议 S4），同样只打一次
let screenLoggedConfig = null;

function getScreenConfig () {
  // 默认值
  const cfg = {
    multiScreen: DEFAULT_SCREEN_CONFIG.multiScreen,
    width: DEFAULT_SCREEN_CONFIG.width,
    height: DEFAULT_SCREEN_CONFIG.height,
    fullscreen: DEFAULT_SCREEN_CONFIG.fullscreen
  };

  try {
    // F4：INI 读取按文件变化缓存；成功日志按配置版本只打一次（未变文件返回同一冻结对象）
    const { config } = loadIniConfig(CONFIG_PATH);
    if (config) {
      cfg.multiScreen = parseBool(config.multiScreen, cfg.multiScreen);
      cfg.width = parseInt(config.width, 10) || cfg.width;
      cfg.height = parseInt(config.height, 10) || cfg.height;
      cfg.fullscreen = parseBool(config.fullscreen, cfg.fullscreen);
      if (config !== screenLoggedConfig) {
        console.log(`[Screen] 已加载分屏配置：${JSON.stringify(cfg)}`);
        screenLoggedConfig = config;
      }
    } else {
      console.warn(`[Screen] 未找到配置文件 ${CONFIG_PATH}，使用默认分屏配置。`);
      // S4：无文件时的有效配置（默认值）也按配置版本只打一次，便于现场日志排查
      if (screenLoggedConfig !== DEFAULT_SCREEN_CONFIG) {
        console.log(`[Screen] 当前分屏配置：${JSON.stringify(cfg)}`);
        screenLoggedConfig = DEFAULT_SCREEN_CONFIG;
      }
    }
  } catch (error) {
    console.error('[Screen] 读取分屏配置失败，使用默认配置。', error);
  }

  return cfg;
}

// ============================================================
// Linux 桌面快捷方式（.desktop）
// ------------------------------------------------------------
// deb 安装后系统菜单通常已自动注册入口，但桌面快捷方式需手动生成。
// 这里在应用启动时（仅 Linux）自动在当前用户桌面创建/更新 .desktop
// 文件，并赋予可执行权限，用户双击即可启动。
// 同时也在 ~/.local/share/applications 生成一份，供系统菜单检索。
// ============================================================
function createDesktopShortcut () {
  if (process.platform !== 'linux') return;

  const APP_NAME = 'Tianjin Metro';
  // 主可执行文件路径（deb 安装后为 /opt/Tianjin Metro/...，含空格）
  const execPath = app.getPath('exe');
  // Exec 字段含空格必须用引号包裹
  const EXEC = `"${execPath}"`;

  // 图标：优先用 deb 安装到系统的 hicolor 图标，其次按文件名（图标主题会自动检索）
  const ICON_CANDIDATES = [
    '/usr/share/icons/hicolor/512x512/apps/tianjin-metro.png',
    'tianjin-metro' // 图标名形式，由桌面环境在主题目录中检索
  ];
  const ICON = ICON_CANDIDATES.find(c => c.startsWith('/') ? fs.existsSync(c) : true);

  // 桌面目录：兼容英文 Desktop 与中文「桌面」
  const home = os.homedir();
  let desktopDir = path.join(home, 'Desktop');
  if (!fs.existsSync(desktopDir) && fs.existsSync(path.join(home, '桌面'))) {
    desktopDir = path.join(home, '桌面');
  }
  const appsDir = path.join(home, '.local', 'share', 'applications');

  const desktopContent = `[Desktop Entry]
Type=Application
Name=${APP_NAME}
Comment=天津地铁 ISCS 客户端
Exec=${EXEC}
Icon=${ICON}
Terminal=false
Categories=Utility;
StartupNotify=true
`;

  try {
    if (!fs.existsSync(appsDir)) {
      fs.mkdirSync(appsDir, { recursive: true });
    }

    // 桌面目录存在才创建桌面快捷方式
    if (fs.existsSync(desktopDir)) {
      const desktopFile = path.join(desktopDir, `${APP_NAME}.desktop`);
      fs.writeFileSync(desktopFile, desktopContent, 'utf-8');
      fs.chmodSync(desktopFile, 0o755); // 桌面 .desktop 需可执行才会被信任
      console.log(`[Shortcut] 已创建桌面快捷方式：${desktopFile}`);
    }

    // 系统菜单入口（可选，增强一致性）
    const appShortcut = path.join(appsDir, `${APP_NAME}.desktop`);
    fs.writeFileSync(appShortcut, desktopContent, 'utf-8');
    fs.chmodSync(appShortcut, 0o755);
    console.log(`[Shortcut] 已创建应用菜单入口：${appShortcut}`);
  } catch (error) {
    console.error('[Shortcut] 创建桌面快捷方式失败：', error);
  }
}

// 清理缓存的函数
// 增强版清理缓存的函数
async function clearCache () {
  try {
    console.log('开始全面清理缓存...');

    // 清理HTTP缓存（包括JS、CSS、图片等）
    await session.defaultSession.clearCache();
    console.log('HTTP缓存清理完成');

    // 清理存储数据中的多种缓存类型
    await session.defaultSession.clearStorageData({
      storages: [
        'cachestorage',   // Cache API（注意：Electron 合法值为 cachestorage，无下划线）
        'serviceworkers', // Service Worker 缓存（注意：Electron 合法值为 serviceworkers，无下划线）
        'filesystem'      // 文件系统
      ]
    });
    console.log('存储数据清理完成');

    // 清除所有会话的cookies（可选，如果需要保留登录状态则不清除）
    // await session.defaultSession.clearStorageData({ storages: ['cookies'] });

    // 清除所有session storage（可选）
    // await session.defaultSession.clearStorageData({ storages: ['session_storage'] });

    // 不清 Cookie（2026-12-24 起）：注入的 mac/stationId 与登录相关 Cookie 需要保留；
    // 如确需清 Cookie，请到开发者工具 Application 面板手动清除

    console.log('缓存清理成功');
    return true;
  } catch (error) {
    console.error('缓存清理失败:', error);
    return false;
  }
}

// ============================================================
// 打印预览（Print Preview）
// ------------------------------------------------------------
// 流程：来源窗口 webContents.printToPDF() 生成 PDF → 写入系统临时目录下本次任务专属
// 子目录（<temp>/tianjin-metro-print-XXXXXX/preview.pdf）→ 新建独立预览窗口加载该
// PDF → 使用 Electron 内置 Chromium PDF Viewer 预览/打印/另存 → 预览窗口关闭后删除
// 对应临时目录。PDF 只是临时中间产物，不写入桌面或业务目录。
// 入口（两个入口汇聚到同一个 openPrintPreview(sourceWin)，目标窗口显式传入，
// 不用 BrowserWindow.getFocusedWindow() 猜测来源）：
//   ① 快捷键 Ctrl+P（macOS 为 Command+P），见 createWindow 中的 before-input-event
//   ② Web API window.electronAPI.printPreview()，见 ipcMain.handle('print:preview')
// ============================================================
// 临时目录前缀（位于 app.getPath('temp') 下）。启动时只清理此前缀下、超过保留时长的残留目录
const PRINT_TEMP_PREFIX = 'tianjin-metro-print-';
// 残留临时目录保留时长：上次异常退出遗留的目录，超过该时间才在下次启动时清理
// （保留一段时间，避免误删另一个正在运行的实例正在使用的目录）
const PRINT_TEMP_STALE_MS = 24 * 60 * 60 * 1000;
// 关闭预览后删除临时目录失败（如文件被短暂占用）时的重试次数与基础间隔
const PRINT_TEMP_REMOVE_RETRIES = 5;
const PRINT_TEMP_REMOVE_RETRY_MS = 500;
// PDF 生成超时：调用方最多等待时长。超时只结束本次等待，不取消底层 printToPDF；
// 底层任务未真正结束前仍保留任务锁（见 printTasks），避免重复启动第二个打印任务
const PRINT_PDF_TIMEOUT_MS = 60 * 1000;
// 预览窗口加载超时
const PRINT_PREVIEW_LOAD_TIMEOUT_MS = 30 * 1000;
// 打印参数在主进程固定，不接受渲染进程传入（margins 单位为英寸；preferCSSPageSize 优先采用页面 @page 定义）
const PRINT_PDF_OPTIONS = {
  pageSize: 'A4',
  landscape: false,
  printBackground: true,
  preferCSSPageSize: true,
  margins: { top: 0.4, bottom: 0.4, left: 0.4, right: 0.4 },
  displayHeaderFooter: false
};
// 打印任务状态：按来源窗口的 webContents 记录尚未结束的底层 printToPDF 任务（不同窗口互不影响）。
// 锁的生命周期跟随底层 printToPDF() Promise：只有其真正 resolve/reject 后才释放；
// 调用方等待超时不会释放锁，避免底层任务仍在执行时再次启动第二个 printToPDF()
const printTasks = new WeakMap();
// F10：打印预览窗口标记（全局刷新时跳过，避免打断正在查看/打印的 PDF）
const printPreviewWindows = new WeakSet();

// 启动时清理上次异常退出遗留的打印临时目录：只处理 temp 下本应用前缀、且超过保留时长的目录
function cleanupStalePrintTempDirs () {
  const tempRoot = app.getPath('temp');
  let names;
  try {
    names = fs.readdirSync(tempRoot);
  } catch (error) {
    console.error('[Print] 读取系统临时目录失败，跳过残留清理：', error);
    return;
  }
  const now = Date.now();
  for (const name of names) {
    if (!name.startsWith(PRINT_TEMP_PREFIX)) continue;
    const dirPath = path.join(tempRoot, name);
    try {
      const stat = fs.statSync(dirPath);
      if (!stat.isDirectory() || now - stat.mtimeMs < PRINT_TEMP_STALE_MS) continue;
      fs.rmSync(dirPath, { recursive: true, force: true });
      console.log(`[Print] 已清理残留的打印临时目录：${dirPath}`);
    } catch (error) {
      console.error(`[Print] 清理残留打印临时目录失败：${dirPath}`, error);
    }
  }
}

// 删除某次打印任务的临时目录：幂等（recursive/force），失败时有界重试，只记录日志不抛出。
// 先同步尝试一次（应用退出流程中 closed 事件之后没有机会再跑异步清理），失败再异步重试
function removePrintTempDir (tempDir) {
  const attempt = (retry) => {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
      return true;
    } catch (error) {
      if (retry >= PRINT_TEMP_REMOVE_RETRIES) {
        console.error(`[Print] 删除打印临时目录失败（留待下次启动清理）：${tempDir}`, error);
        return false;
      }
      setTimeout(() => attempt(retry + 1), PRINT_TEMP_REMOVE_RETRY_MS * (retry + 1));
      return false;
    }
  };
  attempt(0);
}

// 打印预览快捷键判定：Windows/Linux 为 Ctrl+P，macOS 为 Command+P。
// Shift、Alt 及另一侧主修饰键不得同时按下，避免与 Ctrl+Shift+P 等组合键冲突
function isPrintPreviewShortcut (input) {
  if (String(input.key || '').toLowerCase() !== 'p') return false;
  const primary = process.platform === 'darwin' ? input.meta : input.control;
  const other = process.platform === 'darwin' ? input.control : input.meta;
  return !!primary && !other && !input.shift && !input.alt;
}

// 打印请求的可信来源：与登录地址（getAppConfig()，开发模式为 getDevUrl() 解析出的开发地址）同源的 http/https 页面。
// 登录成功/登录失效的跳转都在应用同源内完成，因此不需要放宽；非 http/https 配置一律视为不可信
function isTrustedPrintOrigin (frameUrl) {
  try {
    const appUrl = new URL(getAppConfig());
    if (appUrl.protocol !== 'http:' && appUrl.protocol !== 'https:') return false;
    return new URL(frameUrl).origin === appUrl.origin;
  } catch (error) {
    return false;
  }
}

// 启动底层 printToPDF 任务并登记任务锁。同一来源存在尚未结束的底层任务时直接抛出错误，
// 阻止重复启动。任务锁只在底层 Promise 真正 settle 后释放，超时不会提前释放
function startPrintTask (webContents) {
  if (printTasks.has(webContents)) {
    throw new Error('打印预览失败：当前窗口的打印预览正在生成中，请稍候');
  }
  const task = { settled: false, timedOut: false, promise: null };
  // 延迟到微任务再调用 printToPDF，使同步异常也转为 Promise rejection，统一走锁释放逻辑
  const promise = Promise.resolve().then(() => webContents.printToPDF(PRINT_PDF_OPTIONS));
  task.promise = promise;
  printTasks.set(webContents, task);
  // 只有底层 printToPDF Promise 真正完成/失败才释放锁；超时后晚到的结果/失败只记录并丢弃
  promise.then(
    () => {
      releasePrintTask(webContents, task);
      if (task.timedOut) {
        console.warn('[Print] 等待超时后底层 PDF 生成才完成，结果已丢弃');
      }
    },
    (error) => {
      releasePrintTask(webContents, task);
      if (task.timedOut) {
        console.error('[Print] 等待超时后底层 PDF 生成失败：', error);
      }
    }
  );
  return task;
}

// 释放底层打印任务锁（幂等：仅当 Map 中仍是当前任务时删除）
function releasePrintTask (webContents, task) {
  task.settled = true;
  if (printTasks.get(webContents) === task) {
    printTasks.delete(webContents);
  }
}

// 等待底层打印任务最多 timeoutMs 毫秒：超时只拒绝本次等待并标记已超时，
// 不释放任务锁，也不假设 printToPDF 可取消
function waitForPrintTask (task, timeoutMs) {
  let timer = null;
  const timeout = new Promise((resolve, reject) => {
    timer = setTimeout(() => {
      task.timedOut = true;
      reject(new Error(`超过 ${timeoutMs / 1000} 秒未完成`));
    }, timeoutMs);
  });
  return Promise.race([task.promise, timeout]).finally(() => clearTimeout(timer));
}

// 创建预览窗口并加载本次生成的 PDF。加载完成 resolve(previewWin)；失败/超时/提前关闭时
// 销毁窗口并 reject(Error)。预览窗口关闭（用户关闭、随来源窗口关闭、被销毁）即清理临时目录
function createPrintPreviewWindow (sourceWin, pdfPath, cleanupTempDir, sourceTitle) {
  return new Promise((resolve, reject) => {
    const pdfUrl = pathToFileURL(pdfPath).href;

    // 默认 1200×900，不超过来源窗口所在显示器的工作区，并在该显示器上居中
    let width = 1200;
    let height = 900;
    let x;
    let y;
    try {
      const workArea = screen.getDisplayMatching(sourceWin.getBounds()).workArea;
      width = Math.min(width, workArea.width);
      height = Math.min(height, workArea.height);
      x = workArea.x + Math.max(0, Math.floor((workArea.width - width) / 2));
      y = workArea.y + Math.max(0, Math.floor((workArea.height - height) / 2));
    } catch (error) {
      console.warn('[Print] 获取显示器工作区失败，预览窗口使用默认位置：', error);
    }

    // 独立的安全窗口：保留系统标题栏与标准窗口按钮、可调整大小、不继承全屏；
    // 无 preload、不开放 Node，仅使用 Electron 安全默认配置（内置 PDF Viewer 在该配置下可直接加载 PDF）。
    // parent 指向来源窗口使预览始终位于其上方（全屏主窗口场景不被遮挡）；modal:false 不阻塞来源窗口
    const previewWin = new BrowserWindow({
      width,
      height,
      x,
      y,
      minWidth: 480,
      minHeight: 360,
      title: '打印预览',
      show: false,
      autoHideMenuBar: true,
      parent: sourceWin,
      modal: false,
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true
      }
    });
    printPreviewWindows.add(previewWin);

    const previewContents = previewWin.webContents;
    let settled = false;
    const loadTimer = setTimeout(() => {
      settle(new Error('预览窗口加载超时'));
    }, PRINT_PREVIEW_LOAD_TIMEOUT_MS);
    const settle = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(loadTimer);
      if (error) {
        try {
          if (!previewWin.isDestroyed()) previewWin.destroy();
        } catch (destroyError) {
          console.error('[Print] 销毁预览窗口失败：', destroyError);
        }
        // 正常由 closed 事件清理；这里再兜底一次（cleanupTempDir 幂等），销毁异常时也不遗留临时目录
        cleanupTempDir();
        reject(error);
      } else {
        resolve(previewWin);
      }
    };

    // 仅允许加载本次生成的本地 PDF：拦截页面内发起的其它导航（如 PDF 内的链接注释），
    // 禁止 window.open 新开窗口与 <webview>
    previewContents.on('will-navigate', (event, url) => {
      if (url !== pdfUrl) {
        console.warn(`[Print] 已拦截预览窗口的导航请求：${url}`);
        event.preventDefault();
      }
    });
    previewContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    previewContents.on('will-attach-webview', (event) => event.preventDefault());

    // 窗口标题固定为“打印预览 - <来源页面标题>”，不采用 PDF Viewer 推送的标题：
    // Chromium 生成的 PDF 标题在某些页面会是带查询参数的 URL，不宜进入标题栏/任务栏
    previewWin.on('page-title-updated', (event) => event.preventDefault());

    // 来源窗口关闭时主动销毁预览窗口（不同平台对 parent 联动关闭行为可能不同），
    // 预览窗口销毁后走 closed 清理临时目录
    const onSourceClosed = () => {
      if (!previewWin.isDestroyed()) {
        try {
          previewWin.destroy();
        } catch (error) {
          console.error('[Print] 来源窗口关闭后销毁预览窗口失败：', error);
        }
      }
    };

    // 无论以何种方式关闭（用户关闭、随 parent 关闭、destroy），都只清理本窗口对应的临时目录
    previewWin.on('closed', () => {
      settle(new Error('预览窗口在加载完成前已关闭'));
      if (!sourceWin.isDestroyed()) sourceWin.removeListener('closed', onSourceClosed);
      cleanupTempDir();
    });
    if (!sourceWin.isDestroyed()) {
      sourceWin.once('closed', onSourceClosed);
    }

    // 仅主框架的失败才算加载失败（PDF Viewer 内部还有插件子框架）；
    // ERR_ABORTED(-3) 不视为失败：Chromium 在 PDF Viewer 接管等场景会中断原导航
    previewContents.on('did-fail-load', (event, errorCode, errorDescription, validatedURL, isMainFrame) => {
      if (isMainFrame && errorCode !== -3) {
        settle(new Error(`预览窗口加载失败（${errorCode} ${errorDescription}）`));
      }
    });
    previewWin.once('ready-to-show', () => {
      if (!previewWin.isDestroyed() && !previewWin.isVisible()) previewWin.show();
    });
    previewContents.on('did-finish-load', () => {
      if (!previewWin.isDestroyed()) {
        if (!previewWin.isVisible()) previewWin.show();
        previewWin.setTitle(sourceTitle ? `打印预览 - ${sourceTitle}` : '打印预览');
      }
      settle();
    });
    try {
      previewWin.loadURL(pdfUrl).catch((error) => {
        if (!error || error.code !== 'ERR_ABORTED') {
          settle(new Error(`预览窗口加载失败（${(error && error.message) || error}）`));
        }
      });
    } catch (error) {
      settle(new Error(`预览窗口加载失败（${(error && error.message) || error}）`));
    }
  });
}

// 统一打印业务函数：为 sourceWin 当前页面生成 PDF 并打开预览窗口。
// 成功 resolve({ ok: true })；失败 reject(Error)，错误信息为可直接展示的中文说明
async function openPrintPreview (sourceWin) {
  const sourceContents = sourceWin && !sourceWin.isDestroyed() ? sourceWin.webContents : null;
  if (!sourceContents || sourceContents.isDestroyed()) {
    throw new Error('打印预览失败：请求来源窗口不存在或已关闭');
  }
  // 同一来源窗口同一时刻只允许一个底层 printToPDF 任务；任务锁在底层任务真正结束后才释放
  const task = startPrintTask(sourceContents);

  let tempDir = null;
  let tempDirCleaned = false;
  // 幂等清理：同一任务的临时目录只由一个清理流程处理，重复调用忽略
  const cleanupTempDir = () => {
    if (tempDirCleaned || !tempDir) return;
    tempDirCleaned = true;
    removePrintTempDir(tempDir);
  };
  // 预览窗口标题使用的来源页面标题（生成前取，页面标题可能在生成期间变化）
  let sourceTitle = '';
  try { sourceTitle = String(sourceContents.getTitle() || '').trim().slice(0, 100); } catch (error) { /* ignore */ }
  try {
    // ① 生成 PDF（等待超时只结束本次等待，底层任务锁保持到 printToPDF 真正结束）
    let pdfBuffer;
    try {
      pdfBuffer = await waitForPrintTask(task, PRINT_PDF_TIMEOUT_MS);
    } catch (error) {
      console.error('[Print] PDF 生成失败：', error);
      throw new Error(`打印预览失败：PDF 生成失败（${(error && error.message) || error}）`);
    }
    if (!pdfBuffer || pdfBuffer.length === 0) {
      throw new Error('打印预览失败：PDF 生成结果为空');
    }
    // 生成期间来源窗口已关闭/销毁：放弃本次任务
    if (sourceWin.isDestroyed() || sourceContents.isDestroyed()) {
      throw new Error('打印预览失败：请求来源窗口在生成过程中已关闭');
    }

    // ② 写入本次任务专属临时目录（文件名固定，不接受外部路径），确认写入完整后再加载
    let pdfPath;
    try {
      tempDir = await fs.promises.mkdtemp(path.join(app.getPath('temp'), PRINT_TEMP_PREFIX));
      pdfPath = path.join(tempDir, 'preview.pdf');
      await fs.promises.writeFile(pdfPath, pdfBuffer);
      const written = await fs.promises.stat(pdfPath);
      if (written.size !== pdfBuffer.length) {
        throw new Error(`文件大小不符（${written.size}/${pdfBuffer.length}）`);
      }
    } catch (error) {
      console.error('[Print] 写入临时 PDF 失败：', error);
      throw new Error(`打印预览失败：写入临时文件失败（${(error && error.message) || error}）`);
    }

    // 写入期间来源窗口已关闭/销毁：不再尝试对已销毁的窗口打开预览
    if (sourceWin.isDestroyed() || sourceContents.isDestroyed()) {
      throw new Error('打印预览失败：请求来源窗口在打开预览前已关闭');
    }

    // ③ 打开预览窗口（加载失败时窗口内部已销毁并清理）
    try {
      await createPrintPreviewWindow(sourceWin, pdfPath, cleanupTempDir, sourceTitle);
    } catch (error) {
      console.error('[Print] 预览窗口未能打开：', (error && error.message) || error);
      throw new Error(`打印预览失败：${(error && error.message) || error}`);
    }
    console.log(`[Print] 打印预览已打开：${pdfPath}（${pdfBuffer.length} 字节）`);
    return { ok: true };
  } catch (error) {
    // 失败分支统一清理：预览窗口未建立或已销毁时，回收可能已创建的临时目录
    cleanupTempDir();
    throw error;
  }
  // 注意：不在 finally 中释放任务锁；任务锁在底层 printToPDF Promise settle 后释放
}

// ============================================================
// 主框架导航状态跟踪（0B F1/F8）
// ------------------------------------------------------------
// 记录每个 webContents 的主框架导航状态（状态机见 lib/nav-state.js），用于识别
// "加载失败后停在错误页"：此时 getURL() 仍是原目标 http 地址、did-finish-load 也会
// 触发，仅靠 URL 判断会把错误页当成登录页/业务页。状态在 injectClientData 与展开
// 兜底处消费：失败状态不写 Cookie、不执行注入脚本、不展开、不清理共享存储。
// did-fail-load 分流：主框架非 -3 记错误；主框架 -3（ERR_ABORTED 正常取消）与
// 子框架失败只记警告。
// ============================================================
const navStates = new WeakMap();

function attachNavTracker (webContents) {
  const state = createNavState();
  navStates.set(webContents, state);

  // E45.8.2 起首参是 details 对象（url/isSameDocument/isMainFrame），位置参数已弃用
  webContents.on('did-start-navigation', (details) => {
    const d = details || {};
    onStartNavigation(state, { isMainFrame: d.isMainFrame, isSameDocument: d.isSameDocument });
  });
  webContents.on('did-navigate', () => {
    onDidNavigate(state);
  });
  webContents.on('did-fail-load', (event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (isMainFrame && errorCode === -3) {
      console.warn(`[加载取消][主框架] ERR_ABORTED(-3)，URL=${urlForLog(validatedURL)}`);
    } else if (isMainFrame) {
      console.error(`[加载失败][主框架] code=${errorCode}，描述=${errorDescription}，URL=${urlForLog(validatedURL)}`);
    } else {
      console.warn(`[加载失败][子框架] code=${errorCode}，描述=${errorDescription}，URL=${urlForLog(validatedURL)}`);
    }
    onFailLoad(state, { isMainFrame: isMainFrame === true, errorCode, errorDescription });
  });
}

// 本次主框架导航是否失败（错误页）；未跟踪的 webContents（如打印预览窗口）返回 false
function isMainFrameLoadFailed (webContents) {
  return isPageFailed(navStates.get(webContents));
}

// F2 收窄 ①：进程级闩锁——清共享 localStorage 整个运行期最多执行一次，
// 之后的窗口只刷新自己（每窗口仍最多一次，writeRetryCount 语义不变）
let storageClearDone = false;

// F9：进程级 Cookie 写入记录（键 origin|name → 上次写入值）：值未变则不再重复调用 cookies.set
const writtenCookies = new Map();

// 创建一个窗口（0B F7：只创建窗口并注册全部监听，不接收 url、不发起加载；
// 调用方须在监听注册完成后通过 startLoad(win, url) 发起加载）
// options:
//   display    - 目标显示器（screen.Display），用于定位窗口到指定屏幕
//   width      - 窗口宽
//   height     - 窗口高
//   fullscreen - 是否全屏占满该显示器
// 同一进程内所有窗口共享 defaultSession，localStorage/Cookie/Application 数据统一一份。
function createWindow (options) {
  options = options || {};
  const display = options.display;
  const width = options.width || 1920;
  const height = options.height || 1080;
  const fullscreen = !!options.fullscreen;
  // 登录地址取一次（F5 的 classifyUrl 判定与注入守卫都要用）
  const loginUrl = getAppConfig();

  // 计算窗口在该显示器上的位置：全屏时直接用显示器坐标；非全屏则居中
  let x, y;
  if (display) {
    if (fullscreen) {
      x = display.bounds.x;
      y = display.bounds.y;
    } else {
      x = display.bounds.x + Math.max(0, Math.floor((display.bounds.width - width) / 2));
      y = display.bounds.y + Math.max(0, Math.floor((display.bounds.height - height) / 2));
    }
  }

  const win = new BrowserWindow({
    width,
    height,
    x,
    y,
    frame: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      // 多屏场景下其余屏的窗口可能短时处于后台，Chromium 默认会对其渲染节流，
      // 导致组态图切回前台时需重新光栅化而变慢；关闭节流保证各屏实时渲染
      backgroundThrottling: false
    }
  })

  // 全屏时占满该显示器
  if (fullscreen) {
    win.setFullScreen(true);
  }

  // 隐藏菜单栏
  // win.setMenuBarVisibility(false)

  // 0B F7：窗口加载不在 createWindow 内发起——全部监听注册完成后由调用方
  // 在 bindNavigation 之后调用 startLoad(win, url)，避免 loadURL 早于监听注册

  // 注意：不要在这里自动 openDevTools！开着 DevTools 会显著拖慢组态图
  // （大量 SVG/Canvas）的渲染与资源加载；如需调试，按 F12 或 Ctrl+Shift+I 手动打开

  // ---------------- 加载诊断 ----------------
  // 主框架导航状态跟踪 + did-fail-load 分流日志（见上方「主框架导航状态跟踪」段）
  attachNavTracker(win.webContents);

  // ---------------- 客户端数据注入（MAC / stationId） ----------------
  // 页面加载完成后，将本机 MAC 地址、车站ID 写入 localStorage（Application），供登录接口直接读取。
  //
  // 重要：除整页加载（did-finish-load）外，还监听 SPA 页内路由（did-navigate-in-page）。
  // Web 端“退出登录”多为页内路由跳回登录页，期间前端常会清空 localStorage（连带清掉注入
  // 的 mac），而页内跳转不会触发 did-finish-load —— 若只在该事件写入，就会出现“第一次
  // 登录正常、退出再登录 MAC 为空/不对，必须重启应用”的问题。注入脚本按值比对、缺啥补
  // 啥，幂等可重复调用；写入失败（常见为底层 leveldb 损坏/被锁导致 SecurityError）时，
  // 自动清理本地存储并刷新重试
  let writeRetryCount = 0;
  const injectClientData = () => {
    // F8 闸 1：主框架加载失败（停在错误页）时不写 Cookie、不执行注入脚本
    if (isMainFrameLoadFailed(win.webContents)) {
      console.warn('[inject] 主框架加载失败（错误页），跳过写入');
      return;
    }
    const url = win.webContents.getURL();
    console.log(`[inject] 当前页面 URL：${url}`);

    // F5：错误页（getURL 仍是 http 地址但页面是 chrome-error://）、跨源页、不可解析
    // 地址一律跳过写入，给出明确提示
    if (classifyUrl(url, loginUrl).kind === 'invalid') {
      console.warn(`[localStorage] 当前页面非业务 http/https 源（${urlForLog(url)}），很可能登录页未加载成功，已跳过写入。请检查网络/服务器是否可达。`);
      return;
    }

    const mac = getMacAddress();
    const stationIds = getStationIds();

    // 多个车站ID用英文逗号拼接成字符串存入，例如 "1,2,3"；单个则为 "0" 或 "1"
    const stationIdValue = stationIds.join(',');
    // 将所有要写入的数据打包成一个对象（mac 取不到时写空串，见 lib/client-data.js），
    // 整体 JSON.stringify 后传入页面执行，避免特殊字符破坏脚本
    const payload = buildClientPayload(mac, stationIds);

    // 计算当前页面的源，用于设置 Cookie（Cookie 走独立 SQLite 存储，与 localStorage 的 leveldb 解耦，最可靠）
    let origin = '';
    try { origin = new URL(url).origin; } catch (e) { origin = url; }

    // ① 优先通过主进程 cookies API 写入（可靠通道，localStorage 被禁用时也不受影响）
    // F9：值未变的键跳过 cookies.set，避免每次注入都重复写 Cookie
    const cookieWrites = planCookieWrites(origin, payload, writtenCookies);
    const cookieSetters = cookieWrites.map(({ name, value }) =>
      session.defaultSession.cookies.set({
        url: origin,
        name,
        value,
        path: '/',
        secure: /^https:/i.test(origin),
        httpOnly: false
      }).catch(e => console.error(`[Cookie] 设置 ${name} 失败：`, e))
    );
    Promise.all(cookieSetters).then(() => {
      console.log(`[Cookie] 已写入 ${cookieWrites.length}/${Object.keys(payload).length}，其余值未变跳过`);
    });

    // ② 同时尝试写入 localStorage；若 localStorage 被禁用（SecurityError），则尝试从 cookie 兜底回填
    //    逐项与现有值比对，仅写入缺失或不一致的键，保证重复调用幂等；
    //    脚本首行自检 location.protocol（F8 闸 2：错误页直接返回 skipped，见 lib/client-data.js）
    const script = buildInjectScript(payload);
    win.webContents.executeJavaScript(script, true)
      .then((result) => {
        // F8 闸 2：脚本自检发现非 http/https 源（错误页上 getURL 可能仍是正常地址，
        // 主进程守卫拦不住）→ 不写、不清理存储、不刷新，在任何重试逻辑之前返回
        if (result && result.skipped) {
          console.warn('[inject] 页面不是 http/https 源，已跳过写入；不清理存储、不刷新');
          return;
        }
        if (result && result.ok) {
          writeRetryCount = 0; // 写入成功，重置重试计数
          if (result.changed && result.changed.length > 0) {
            console.log(`[注入] 已写入/修正 localStorage 键：${result.changed.join('/')}（mac=${mac}，stationId=${stationIdValue}）`);
          } else {
            console.log('[注入] localStorage 中 mac/stationId 均已存在且一致，无需重写');
          }
        } else {
          console.error('[写入 localStorage 失败]：', result && (result.name + ': ' + result.message));
          if (result && result.stack) console.error(result.stack);
          console.warn('[localStorage] 该环境 localStorage 不可用；Web 端不读取 Cookie，业务可能读到空 MAC。');
          // 仅重试一次，避免与 cookie 写入产生竞态导致死循环
          if (writeRetryCount < 1) {
            writeRetryCount++;
            // F2 收窄：清共享存储进程级最多一次（storageClearDone），之后的窗口只刷新自己；
            // reload 前判窗口与 webContents 有效（销毁后的异步回调不再抛异常）
            if (!storageClearDone) {
              storageClearDone = true;
              session.defaultSession.clearStorageData({ storages: ['localstorage'] })
                .then(() => {
                  console.log(`[localStorage] 已清理本地存储，刷新页面重试（第 ${writeRetryCount} 次）`);
                  if (!win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.reload();
                })
                .catch(e => console.error('[localStorage] 清理本地存储失败：', e));
            } else {
              console.log(`[localStorage] 共享存储本轮已清理过，仅刷新本窗口重试（第 ${writeRetryCount} 次）`);
              if (!win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.reload();
            }
          }
        }
      })
      .catch((err) => {
        // executeJavaScript 自身失败（脚本语法/无法注入/页面为错误页等）
        console.error('[executeJavaScript 执行失败]（页面可能未正常加载）：', err);
      });
  };

  // 整页加载完成后注入（首次启动、刷新、loadURL 均会触发）
  win.webContents.on('did-finish-load', injectClientData);
  // SPA 页内路由变化（典型：退出登录跳回登录页）后校验并补写，
  // 防止前端清空 localStorage 导致再次登录时读到空 MAC
  win.webContents.on('did-navigate-in-page', () => {
    console.log('[inject] 检测到页内导航，校验 mac/stationId 是否需要补写');
    injectClientData();
  });

  // 注册局部快捷键（只在当前窗口有焦点时生效）
  win.webContents.on('before-input-event', (event, input) => {
    // F12 或 Ctrl+Shift+I 切换开发者工具（DevTools）
    if (input.key === 'F12' || (input.control && input.shift && input.key.toLowerCase() === 'i')) {
      event.preventDefault();
      if (win.webContents.isDevToolsOpened()) {
        win.webContents.closeDevTools();
      } else {
        win.webContents.openDevTools({ mode: 'detach' });
      }
      return;
    }

    // Ctrl+Shift+R 快捷键强制刷新当前窗口：跳过缓存重新下载本页全部资源并回写缓存
    // （不删缓存、不清 Cookie，draw.io 等下次加载仍走缓存）。只更新 web 前端请用页面上的「界面更新」按钮
    if (input.control && input.shift && input.key.toLowerCase() === 'r') {
      event.preventDefault();
      console.log('检测到Ctrl+Shift+R快捷键，强制刷新当前窗口');
      win.webContents.reloadIgnoringCache();
    }

    // Ctrl+P（macOS 为 Command+P）打开当前窗口的打印预览：只在 keyDown 且非自动重复时触发，
    // 拦截默认行为后调用统一打印函数（使用本窗口闭包中的 win，而非全局焦点窗口）
    if (input.type === 'keyDown' && !input.isAutoRepeat && isPrintPreviewShortcut(input)) {
      event.preventDefault();
      openPrintPreview(win).catch((error) => {
        console.error('[Print] 快捷键触发打印预览失败：', (error && error.message) || error);
      });
    }
  });

  return win;
}

// ============================================================
// 启动主窗口并按分屏配置展开其余屏幕
// ------------------------------------------------------------
// 1. 在主显示器创建窗口，加载"登录页"（getAppConfig 地址）。
// 2. 若 multiScreen=true 且存在多个显示器：监听主窗口导航，一旦检测到
//    离开登录页（视为登录成功），即为其余显示器各开一个窗口，加载 homeUrl。
// 3. 所有窗口共享同一 session 的 Cookie，免重复登录、数据只有一份。
// ============================================================
function createWindowOnScreen () {
  const cfg = getScreenConfig();
  const allDisplays = screen.getAllDisplays();
  const loginUrl = getAppConfig();
  const primaryDisplay = screen.getPrimaryDisplay();

  console.log(`[Screen] 主显示器：(${Math.round(primaryDisplay.bounds.x)},${Math.round(primaryDisplay.bounds.y)} ${primaryDisplay.bounds.width}×${primaryDisplay.bounds.height})；共 ${allDisplays.length} 个显示器。`);

  // 主窗口：只创建窗口并注册监听，监听注册完成后再加载登录页（见 startLoad，F7）
  const win = createWindow({
    display: primaryDisplay,
    width: cfg.width,
    height: cfg.height,
    fullscreen: cfg.fullscreen
  });

  // 未开启分屏或仅一个显示器：登录前后都只有一个主窗口。
  // 0B F7：提前返回路径同样要在返回前发起加载（原先加载发生在 createWindow 内）
  if (!cfg.multiScreen || allDisplays.length <= 1) {
    console.log('[Screen] 未开启分屏或仅一个显示器，保持单窗口。');
    startLoad(win, loginUrl);
    return;
  }

  // 已展开标记，避免重复展开
  let expanded = false;
  // 登出处理中标记，避免登出期间误触发展开
  let loggingOut = false;

  // 登出处理：任意窗口回到登录页时触发
  //   - 关闭除主窗口外的所有窗口
  //   - 主窗口重新加载登录页
  //   - 重置展开标记，以便下次登录成功后再次展开
  const handleLogout = () => {
    if (loggingOut) return;
    loggingOut = true;
    console.log('[Screen] 检测到登出（回到登录页），开始回收其余屏窗口并重置主窗口。');

    // 关闭除主窗口外的所有窗口
    for (const w of BrowserWindow.getAllWindows()) {
      if (w !== win && !w.isDestroyed()) {
        try { w.destroy(); } catch (e) { console.error('[Screen] 关闭其余窗口失败：', e); }
      }
    }

    expanded = false; // 重置展开标记，便于下次登录成功后再展开

    // 主窗口重新加载登录页（若已在登录页则不重复加载）
    if (!win.isDestroyed()) {
      const cur = win.webContents.getURL();
      if (classifyUrl(cur, loginUrl).kind !== 'login') {
        console.log('[Screen] 主窗口加载回登录页。');
        startLoad(win, loginUrl);
      }
    }

    loggingOut = false;
  };

  // 给某个窗口绑定"导航监听"：
  //   - 离开登录页（仅主窗口） -> 视为登录成功，展开其余屏
  //   - 回到登录页（任意窗口） -> 视为登出，回收其余屏并重置主窗口
  const bindNavigation = (browserWin, isPrimary) => {
    // F5：URL 判定统一收口到 classifyUrl（错误页/跨源/不可解析不再参与判定）；
    // onNavigated 的 isMainFrame 由两个事件分别给出，子框架导航一律忽略
    const onNavigated = (navUrl, isMainFrame) => {
      if (!isMainFrame) return;
      const verdict = classifyUrl(navUrl, loginUrl);
      if (verdict.kind === 'login') {
        // 任意窗口回到登录页 = 登出
        console.log(`[Screen] 导航回到登录页 -> ${urlForLog(navUrl)}`);
        handleLogout();
      } else if (verdict.kind === 'business' && isPrimary) {
        // 仅主窗口离开登录页 = 登录成功，展开其余屏
        console.log(`[Screen] 主窗口导航离开登录页 -> ${urlForLog(navUrl)}`);
        expandOtherDisplays(navUrl);
      } else if (verdict.kind === 'invalid') {
        console.warn(`[Screen] 忽略非业务导航：${verdict.reason || 'unknown'} ${urlForLog(navUrl)}`);
      }
    };
    browserWin.webContents.on('did-navigate', (event, navUrl) => onNavigated(navUrl, true));
    browserWin.webContents.on('did-navigate-in-page', (event, navUrl, isMainFrame) => {
      onNavigated(navUrl, isMainFrame === true);
    });

    // 主窗口兜底：若加载完成后 URL 已不在登录页（如 Cookie 仍有效直接进入业务页），也展开
    if (isPrimary) {
      browserWin.webContents.on('did-finish-load', () => {
        // F8：错误页也会触发 did-finish-load，不能当作已进入业务页
        if (isMainFrameLoadFailed(browserWin.webContents)) {
          console.warn('[Screen] did-finish-load 时主框架处于失败状态（错误页），不展开');
          return;
        }
        const cur = browserWin.webContents.getURL();
        if (classifyUrl(cur, loginUrl).kind === 'business') {
          console.log(`[Screen] did-finish-load 时主窗口已不在登录页 -> ${urlForLog(cur)}`);
          expandOtherDisplays(cur);
        }
      });
    }
  };

  // 其余屏直接加载主窗口当前 URL（即登录成功后跳转的业务页地址），无需额外配置
  const expandOtherDisplays = (currentUrl) => {
    if (expanded || loggingOut) return;
    // F6：主窗口已销毁（窗口已关闭）则无法确定其所在屏，也不再展开
    if (win.isDestroyed()) {
      console.warn('[Screen] 主窗口已销毁，跳过展开其余屏');
      return;
    }
    // F5：展开目标必须是同源业务页；登录地址不是合法的业务目标，删除 getAppConfig 兜底
    const verdict = classifyUrl(currentUrl, loginUrl);
    if (verdict.kind !== 'business') {
      console.warn(`[Screen] 忽略非业务展开目标：${verdict.reason || 'unknown'} ${urlForLog(currentUrl)}`);
      return;
    }
    expanded = true;
    const targetUrl = currentUrl || win.webContents.getURL();
    // F6：展开时现取显示器列表，跳过主窗口当前所在屏（而非启动快照的主显示器 id）
    const displays = screen.getAllDisplays();
    const mainDisplayId = screen.getDisplayMatching(win.getBounds()).id;
    console.log(`[Screen] 检测到登录成功，开始为其余显示器展开窗口（本次共 ${displays.length} 个显示器，主窗口所在屏 #${mainDisplayId}），加载：${urlForLog(targetUrl)}`);

    for (const display of displays) {
      // 跳过主窗口当前所在屏（主窗口已在上面创建）
      if (display.id === mainDisplayId) continue;

      console.log(`[Screen] 在显示器 #${display.id} 展开窗口：` +
        `(${Math.round(display.bounds.x)},${Math.round(display.bounds.y)} ${display.bounds.width}×${display.bounds.height})`);

      const sub = createWindow({
        display,
        width: cfg.width,
        height: cfg.height,
        fullscreen: cfg.fullscreen
      });
      // 其余屏窗口同样监听登出（回到登录页）；监听注册完成后再加载（F7）
      bindNavigation(sub, false);
      startLoad(sub, targetUrl);
    }
  };

  // 主窗口绑定导航监听，注册完成后再加载登录页（F7）
  bindNavigation(win, true);
  startLoad(win, loginUrl);
}

ipcMain.on('close-app', async (event) => {
  const window = BrowserWindow.getFocusedWindow();
  // 注意：关闭时不再清空 HTTP 缓存。组态图（SVG/图片/JS）依赖磁盘缓存加速
  // 二次加载（与 Chrome 行为一致），每次退出都清空会导致下次启动/切换组态图
  // 全部走网络重新拉取而变慢。更新前端请用页面上的「界面更新」按钮或 Ctrl+Shift+R；
  // 彻底清空缓存请用 CommandOrControl+Shift+Delete。
  if (window) {
    window.close();
  }
});

// 打印预览 IPC：window.electronAPI.printPreview() → ipcRenderer.invoke('print:preview')
// 安全校验：① 仅页面主框架 ② 来源属于可信应用 origin ③ 来源窗口存在且未销毁；不接受页面的任何入参
ipcMain.handle('print:preview', async (event) => {
  const sender = event.sender;
  const mainFrame = sender && !sender.isDestroyed() ? sender.mainFrame : null;
  const senderFrame = event.senderFrame;
  if (!mainFrame || !senderFrame || senderFrame.isDestroyed()) {
    throw new Error('打印预览失败：发起打印请求的页面框架已失效');
  }
  // senderFrame 与 mainFrame 为同一 WebFrameMain 时即主框架；保险起见再比对 frameTreeNodeId
  const isMainFrame = senderFrame === mainFrame ||
    (Number.isInteger(senderFrame.frameTreeNodeId) && senderFrame.frameTreeNodeId === mainFrame.frameTreeNodeId);
  if (!isMainFrame) {
    console.warn(`[Print] 已拒绝非主框架发起的打印预览请求：${senderFrame.url}`);
    throw new Error('打印预览失败：仅允许页面主框架发起打印预览');
  }
  if (!isTrustedPrintOrigin(senderFrame.url)) {
    console.warn(`[Print] 已拒绝不可信来源的打印预览请求：${senderFrame.url}`);
    throw new Error('打印预览失败：请求来源不在可信应用范围内');
  }
  const sourceWin = BrowserWindow.fromWebContents(sender);
  if (!sourceWin || sourceWin.isDestroyed()) {
    throw new Error('打印预览失败：请求来源窗口不存在或已关闭');
  }
  return openPrintPreview(sourceWin);
});

// app.whenReady().then(createWindow)

app.whenReady().then(async () => {
  // 清理上次异常退出遗留的打印预览临时目录（仅本应用前缀且足够陈旧的目录）
  cleanupStalePrintTempDirs();

  // 启动时不清缓存：组态图（SVG/图片/JS）依赖磁盘缓存加速二次加载，与 Chrome 行为一致；
  // 入口 HTML 的缓存由 prewarmEntry 在每次 loadURL 前刷新，发版后重启即可拿到最新前端
  console.log('[启动] 保留磁盘缓存以加速组态图二次加载');

  // Linux 下首次启动时自动创建桌面快捷方式（仅 Linux 生效）
  createDesktopShortcut();

  createWindowOnScreen();

  // 注册全局快捷键（在任何应用窗口都能触发）——兜底：彻底清空 HTTP 缓存并刷新所有窗口
  // （不清 Cookie；会连带清掉 draw.io 缓存，日常更新前端请用页面「界面更新」按钮或 Ctrl+Shift+R）
  // 注意：全局快捷键可能会与系统或其他应用的快捷键冲突
  const ret = globalShortcut.register('CommandOrControl+Shift+Delete', () => {
    console.log('检测到全局快捷键CommandOrControl+Shift+Delete，清空 HTTP 缓存并刷新所有窗口');
    clearCache().then(success => {
      // 刷新所有窗口（F10：跳过打印预览窗口，并判窗口/webContents 有效）
      if (success) {
        BrowserWindow.getAllWindows().forEach(window => {
          if (printPreviewWindows.has(window)) return;
          if (window.isDestroyed() || window.webContents.isDestroyed()) return;
          window.webContents.reload();
        });
      }
    });
  });

  if (!ret) {
    console.log('全局快捷键注册失败');
  }
});

// 当应用退出时，取消注册所有全局快捷键
app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindowOnScreen()
  }
})