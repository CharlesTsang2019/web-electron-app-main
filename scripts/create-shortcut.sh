#!/usr/bin/env bash
# ============================================================
# Tianjin Metro - Linux 桌面快捷方式生成脚本
# ------------------------------------------------------------
# 适用场景：
#   1. AppImage 方式：下载 .AppImage 后运行本脚本，自动在桌面
#      和系统菜单创建快捷方式。
#   2. deb 方式：已安装的 deb 通常自带菜单入口，如仍需桌面快捷
#      方式，也可用本脚本（不传参即指向 /opt 下的已安装二进制）。
#
# 用法：
#   ./create-shortcut.sh                       # 自动探测 AppImage 或已安装二进制
#   ./create-shortcut.sh "/path/Tianjin Metro-1.0.0.AppImage"  # 指定 AppImage
#
# 说明：本脚本仅处理当前用户（无需 sudo）。
# ============================================================
set -euo pipefail

APP_NAME="Tianjin Metro"
APP_COMMENT="天津地铁 ISCS 客户端"
ICON_NAME="tianjin-metro"   # 系统 hicolor 主题图标名（deb 安装后存在）

# 1. 解析目标可执行文件
TARGET="${1:-}"
if [ -z "$TARGET" ]; then
  # 自动探测：优先 AppImage，其次已安装二进制
  DIR="$(cd "$(dirname "$0")" && pwd)"
  # 先找同目录下最新的 AppImage
  TARGET="$(ls -t "$DIR"/*.AppImage 2>/dev/null | head -n 1 || true)"
  if [ -z "$TARGET" ]; then
    # 再找 /opt 下的已安装二进制（productName 带空格）
    for p in "/opt/${APP_NAME}/tianjin-metro" "/opt/tianjin-metro/tianjin-metro"; do
      if [ -x "$p" ]; then TARGET="$p"; break; fi
    done
  fi
fi

if [ -z "$TARGET" ] || [ ! -e "$TARGET" ]; then
  echo "❌ 未找到可执行文件。"
  echo "   用法: $0 \"<路径/到/Tianjin Metro-1.0.0.AppImage>\""
  exit 1
fi

# AppImage 需要可执行权限
if [[ "$TARGET" == *.AppImage ]]; then
  chmod +x "$TARGET"
fi

echo "ℹ️  目标程序：$TARGET"

# 2. 确定 desktop 文件内容
DESKTOP_ENTRY="[Desktop Entry]
Type=Application
Name=${APP_NAME}
Comment=${APP_COMMENT}
Exec=\"${TARGET}\"
Icon=${ICON_NAME}
Terminal=false
Categories=Utility;
StartupNotify=true
"

# 3. 写入系统应用菜单目录（保证图标检索生效）
APPS_DIR="${HOME}/.local/share/applications"
mkdir -p "$APPS_DIR"
APPS_FILE="${APPS_DIR}/${APP_NAME}.desktop"
printf '%s\n' "$DESKTOP_ENTRY" > "$APPS_FILE"
chmod 755 "$APPS_FILE"
echo "✅ 已创建应用菜单入口：$APPS_FILE"

# 4. 写入桌面快捷方式（若桌面目录存在）
DESKTOP_DIR="${HOME}/Desktop"
# 兼容中文系统桌面目录名
if [ ! -d "$DESKTOP_DIR" ] && [ -d "${HOME}/桌面" ]; then
  DESKTOP_DIR="${HOME}/桌面"
fi

if [ -d "$DESKTOP_DIR" ]; then
  DESKTOP_FILE="${DESKTOP_DIR}/${APP_NAME}.desktop"
  printf '%s\n' "$DESKTOP_ENTRY" > "$DESKTOP_FILE"
  chmod 755 "$DESKTOP_FILE"
  echo "✅ 已创建桌面快捷方式：$DESKTOP_FILE"
else
  echo "⚠️  未找到桌面目录（${HOME}/Desktop 或 ${HOME}/桌面），跳过桌面快捷方式。"
fi

# 5. 刷新桌面数据库（更新菜单，可选）
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database "$APPS_DIR" 2>/dev/null || true
fi

echo ""
echo "🎉 完成！现在可从桌面或应用菜单双击启动「${APP_NAME}」。"
echo "   首次双击 .desktop 若被系统询问是否信任，请选择「允许/Trust」。"
