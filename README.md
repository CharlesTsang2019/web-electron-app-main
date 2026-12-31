# Web Electron App

这是一个基于 Electron 的 Web 应用程序项目（天津地铁 ISCS 客户端），适用于需要将 Web 页面打包为桌面应用的场景。支持 **Windows** 与 **Linux（Ubuntu 等）** 平台。

## 功能简介
- 使用 Electron 构建跨平台桌面应用
- 可加载本地或远程 Web 页面
- 支持自定义窗口样式和交互逻辑
- 多显示器分屏（登录成功后各屏各开窗口，共用同一会话 Cookie）
- 通过外部 INI 配置文件加载登录地址，无需重新打包即可切换服务器
- 自动获取本机 MAC 地址写入页面，供登录接口读取

## 安装指南
1. 确保已安装 [Node.js](https://nodejs.org)（要求 22.12.0 或以上，推荐 Node.js 22 LTS）和 [npm](https://www.npmjs.com/)
2. 进入项目目录并安装依赖
   ```bash
   cd web-electron-app
   npm install
   ```

### Ubuntu 环境准备（打包前必装）
在 Ubuntu 上执行 `npm run build:linux` 前，需要先安装 Node.js/npm 及 electron-builder 打包所需的系统依赖。

> ⚠️ **版本要求**：本项目依赖 electron-builder 26 + Electron 45，要求 **Node.js ≥ 22.12.0**（推荐 Node.js 22 LTS）。
> 若出现 `Error: Cannot find module 'fs/promises'`，说明当前 Node 版本过低（< 14），请按下方步骤升级。

**① 安装 Node.js + npm**（**不要**直接用 `apt install nodejs`，Ubuntu 仓库自带版本往往过旧）。

推荐方式 A：**nvm**（可灵活切换版本，不影响系统 Node）：
```bash
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.39.7/install.sh | bash
# 重新打开终端或 source 配置后：
nvm install 22        # 安装 Node 22 LTS（需 ≥ 22.12.0）
nvm use 22
node -v               # 确认 v22.x.x（≥ 22.12.0；npm 随 Node 一并安装）
npm -v
```

推荐方式 B：**NodeSource**（系统级安装）：
```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs
node -v               # 确认 v22.x.x（≥ 22.12.0）
```

**② 安装打包系统依赖**（生成 deb/AppImage 需要）：
```bash
sudo apt-get update
sudo apt-get install -y \
  build-essential \
  dpkg \
  fakeroot \
  libelf-dev \
  libnss3 \
  libxtst6 \
  libgtk-3-0 \
  libnotify4 \
  libasound2 \
  libgbm1 \
  libxss1 \
  rpm \
  wget
```
> 说明：`build-essential/dpkg/fakeroot/libelf-dev` 是 electron-builder 生成 deb 的基础依赖；其余库是 Electron 运行时（以及打包后运行）所需的图形/音频库。

**③ 安装项目依赖并打包**：
```bash
# 重要：首次/升级 Node 后必须先清理旧依赖，否则会缓存不兼容的旧版本
rm -rf node_modules package-lock.json
npm install
npm run build:linux
```
产物输出到 [`dist`](dist) 目录。

#### 常见问题排查

**① electron-builder 启动即崩：`Package subpath './blake2.js' is not defined by "exports" in .../@noble/hashes/package.json`，或 `ERR_REQUIRE_ESM ... @noble/hashes/blake2.js`**
两者都出在 `@noble/hashes`：electron-builder 26.14–26.15 的 `app-builder-lib` 依赖该包 2.x（纯 ESM，`require()` 加载会报 `ERR_REQUIRE_ESM`），早期曾用 `overrides` 把它钉到 1.6.0；但 1.6.0 没有 `./blake2.js` 导出，于是换成上面的崩溃。自 electron-builder 26.16.0 起 `app-builder-lib` 已改为依赖 `@noble/hashes ^1.8.0`（重新提供 `./blake2.js`），本项目已删除该 `overrides` 并把 electron-builder 升到 `^26.18.0`。再遇到上述任一报错，说明本地还是旧的 `node_modules`/锁文件，按锁文件重装即可：
```bash
rm -rf node_modules
npm ci
npm run build:linux
```

**② `Error: Cannot find module 'fs/promises'`**
这是 **Node.js 版本过低**（< 14）的典型表现。本项目 [`index.js`](index.js) 本身未使用该模块，报错来自依赖。解决：按上面「① 安装 Node.js」升级到 Node 22.12.0+，重新 `npm install` 后再打包。

**③ `npm install` 后没有下载到 Electron 二进制，或 `ELECTRON_SKIP_BINARY_DOWNLOAD` 不再生效**
Electron 42 起，`electron` npm 包不再在 `npm install` 的 postinstall 阶段下载二进制，改为**首次运行时**下载（`npm start` / `npm run start:win` 或 `npx electron --version` 时；electron-builder 打包时也会按需下载 Electron 发行包）。`npm install` 后 `node_modules/electron/dist` 不存在属正常现象。默认从 GitHub Releases 下载；网络受限时可在命令行设置镜像环境变量（不要写进仓库文件）：
```bash
ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ npm run build:win
```
electron-builder 打包时还需下载 NSIS、win-codesign 等工具集（electron-userland/electron-builder-binaries）。若这部分下载超时或 ECONNRESET，可同时设置：
```bash
ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/ npm run build:win
```

## 配置文件部署（重要）
应用启动时会从**固定路径**读取 `iscs.ini` 来加载登录页地址。路径按操作系统区分：

| 操作系统 | 配置文件路径 |
| -------- | ------------ |
| Windows  | `C:\Metrolic\iscs.ini` |
| Linux    | `/etc/Metrolic/iscs.ini` |

若文件不存在或必要字段缺失，应用会回退到内置默认地址。

### Windows
```powershell
New-Item -ItemType Directory -Force -Path C:\Metrolic
Copy-Item iscs.ini C:\Metrolic\iscs.ini
```

### Linux（Ubuntu 等）
```bash
sudo mkdir -p /etc/Metrolic
sudo cp iscs.ini /etc/Metrolic/iscs.ini
sudo chmod 644 /etc/Metrolic/iscs.ini
```

配置字段说明见 [`iscs.ini`](iscs.ini) 内注释（`protocol` / `host` / `port` / `path` / `projectId` / `stationId` / 分屏配置）。

## 运行应用
按外部配置 `C:\Metrolic\iscs.ini`（Linux / macOS：`/etc/Metrolic/iscs.ini`）加载登录页；未配置时回退内置默认地址。
```bash
npm start
# Windows（设置 UTF-8 编码）
npm run start:win
```

## 本地开发（加载本机 React 开发页）
先启动前端工程（mainPlatform）的 Umi Dev，再复制模板并按本机情况修改地址：
```bash
cp .env.example .env.local   # Windows cmd：copy .env.example .env.local
npm run dev                  # macOS / Linux
npm run dev:win              # Windows
```
- 开发地址取值优先级：系统环境变量 `METRO_DEV_URL` > 应用根目录 `.env.local` 的 `METRO_DEV_URL` > 内置默认地址；须为 http/https 绝对地址，非法值会打印警告并回退默认地址。
- 本机 Umi Dev 端口或 IP 与默认值不同时，改 `.env.local` 里的 `METRO_DEV_URL`（每台开发机可能不同）。
- `.env.local` 是本机私有文件，已被 `.gitignore` 忽略，也不会进入安装包；模板见 [`.env.example`](.env.example)。
- 仅「未打包运行 且 `METRO_DEV=1`」时走开发地址；`npm start` 与打包产物始终走 `iscs.ini` 配置。

## 构建应用

### Windows（NSIS 安装包）
```bash
npm run build:win
# 或 npm run build（默认使用 build 配置）
```

### Linux / Ubuntu（deb + AppImage）
```bash
npm run build:linux
```

构建产物输出到 [`dist`](dist) 目录：
- `Tianjin Metro-1.1.0.deb` — Debian/Ubuntu 安装包
- `Tianjin Metro-1.1.0.AppImage` — 免安装可直接运行的镜像

> 注意：如需在 Windows 上交叉编译 Linux 包，需要 Docker 环境（electron-builder 支持）。推荐在 Ubuntu 机器上直接执行 `npm run build:linux`，依赖最少、最稳定。

### 安装运行（Ubuntu）
```bash
# 方式一：deb 安装
sudo dpkg -i "Tianjin Metro-1.1.0.deb"
# 安装依赖（若提示缺少依赖）
sudo apt-get install -f
# 安装后从应用菜单启动，或命令行：
/opt/Tianjin Metro/tianjin-metro

# 方式二：AppImage 直接运行
chmod +x "Tianjin Metro-1.1.0.AppImage"
./"Tianjin Metro-1.1.0.AppImage"
```

## 桌面快捷方式（Linux）

### 方式一：自动（deb 安装后，推荐）
通过 `deb` 安装后，**首次启动应用时会自动在桌面创建快捷方式**（见 [`index.js`](index.js) 的 `createDesktopShortcut`），同时注册系统菜单入口。双击桌面图标即可启动。

> 首次双击 `.desktop` 文件时，部分桌面环境（如 GNOME）会询问是否「信任/允许启动」，请选择允许。

### 方式二：手动脚本（适用 AppImage）
项目提供 [`scripts/create-shortcut.sh`](scripts/create-shortcut.sh)，可一键在桌面和系统菜单创建快捷方式（仅处理当前用户，无需 sudo）：

```bash
# 自动探测 AppImage 或已安装二进制
chmod +x scripts/create-shortcut.sh
./scripts/create-shortcut.sh

# 或显式指定 AppImage 路径
./scripts/create-shortcut.sh "Tianjin Metro-1.1.0.AppImage"
```

脚本会：
- 在 `~/Desktop`（或中文系统的 `~/桌面`）创建 `.desktop` 快捷方式
- 在 `~/.local/share/applications` 注册应用菜单入口
- 自动给 AppImage 与 `.desktop` 添加可执行权限
- 刷新桌面数据库（若可用）

### 打包脚本一览
| 命令 | 说明 |
| ---- | ---- |
| `npm start` | 按 `iscs.ini` 配置运行（跨平台） |
| `npm run start:win` | Windows 下按 `iscs.ini` 配置运行（设置 UTF-8 编码） |
| `npm run dev` | 开发态运行，加载本机 React 开发页（跨平台） |
| `npm run dev:win` | Windows 下开发态运行（设置 UTF-8 编码并启用 `METRO_DEV`） |
| `npm run build` | 按 `build` 配置打包（默认 Windows） |
| `npm run build:win` | 仅打包 Windows NSIS 安装包 |
| `npm run build:linux` | 仅打包 Linux deb + AppImage |
| `npm run package:dir` | 仅解包 Windows 目录（调试用） |

## 快捷键
- `F12` / `Ctrl+Shift+I`：切换开发者工具
- `Ctrl+Shift+R`：强制刷新当前窗口（全部资源重新下载，不删缓存、不清 Cookie）
- `Ctrl+Shift+Delete`：兜底，彻底清空 HTTP 缓存并刷新所有窗口（不清 Cookie）
- 页面状态栏「界面更新」按钮：带进度条，只更新 web 前端资源缓存，组态图（draw.io）缓存不动

## 项目结构
- [`index.js`](index.js) — Electron 主进程逻辑（窗口、配置、MAC、分屏）
- [`lib/`](lib/) — 纯逻辑模块（主框架导航状态、客户端注入数据、INI 配置读取缓存），可脱离 Electron 单测
- [`test/`](test/) — 纯逻辑单元测试（`npm run test:unit` / `node --test`）
- [`preload.js`](preload.js) — 预加载脚本（暴露关闭应用能力到渲染层）
- [`iscs.ini`](iscs.ini) — 外部配置文件模板
- [`.env.example`](.env.example) — 开发环境变量模板（复制为 `.env.local`，见「本地开发」）
- [`build/icon.png`](build/icon.png) — Linux 打包图标

## 许可证
本项目采用 MIT 许可证，请查看项目中的 LICENSE 文件了解详细条款。

## 贡献
欢迎提交 Issue 和 Pull Request！请遵循项目代码规范并确保代码质量。
