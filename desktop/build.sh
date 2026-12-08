#!/bin/bash
# Twig macOS source build (current architecture).
set -euo pipefail

DESKTOP="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$DESKTOP/.." && pwd)"
APPDIR="$DESKTOP/app"
BUILD_ID="${TWIG_BUILD_ID:-providers-1.1.0-$(date +%Y%m%d-%H%M%S)}"
BUILD_ROOT="${TWIG_BUILD_ROOT:-$DESKTOP/build}"
OUTPUT_ROOT="${TWIG_OUTPUT_ROOT:-$DESKTOP/dist}"
STAGE="$BUILD_ROOT/$BUILD_ID/stage"
DIST="$OUTPUT_ROOT/$BUILD_ID"
DMGSTAGE="$BUILD_ROOT/$BUILD_ID/dmgstage"
ELECTRON_VERSION="45.6.1"
APP_VERSION="1.1.1"

ARCH="$(uname -m)"
case "$ARCH" in
  arm64) PKG_ARCH=arm64 ;;
  x86_64) PKG_ARCH=x64 ;;
  *) echo "错误：不支持的架构 ${ARCH}（本脚本只构建当前 Mac 架构，不生成 Universal）" >&2; exit 1 ;;
esac

say() { printf '\n== %s ==\n' "$1"; }

say "1/8 校验依赖与 lockfile"
cd "$APPDIR"
[ -f package-lock.json ] || { echo "缺少 package-lock.json" >&2; exit 1; }
npm ci --no-audit --no-fund
# 某些环境跳过 Electron 的 postinstall；确保二进制存在且不依赖全局 CLI。
if [ ! -f node_modules/electron/path.txt ]; then
  node node_modules/electron/install.js
fi
[ -f node_modules/electron/dist/Electron.app/Contents/MacOS/Electron ] || { echo "Electron 二进制缺失" >&2; exit 1; }

say "2/8 清理 stage 并编译 Swift Keychain 助手"
[ ! -e "$STAGE" ] && [ ! -e "$DMGSTAGE" ] && [ ! -e "$DIST" ] || { echo "拒绝覆盖已有构建或产物目录" >&2; exit 1; }
mkdir -p "$STAGE/bin" "$STAGE/html"
swiftc -O -target "${ARCH}-apple-macos13.0" -o "$STAGE/bin/keychain-helper" "$DESKTOP/helper/KeychainHelper.swift"
cp "$STAGE/bin/keychain-helper" "$DESKTOP/helper/keychain-helper"
chmod 755 "$STAGE/bin/keychain-helper" "$DESKTOP/helper/keychain-helper"

say "3/8 装配最小应用源码与仅运行依赖（不复制会话记录、凭证、日志、.git）"
cp -R "$APPDIR/src" "$STAGE/src"
cp "$APPDIR/package.json" "$STAGE/package.json"
cp "$APPDIR/package-lock.json" "$STAGE/package-lock.json"
cp "$APPDIR/html/branch-chat-live.html" "$STAGE/html/branch-chat-live.html"
cp "$DESKTOP/THIRD_PARTY_NOTICES.md" "$STAGE/THIRD_PARTY_NOTICES.md"
mkdir -p "$STAGE/html/vendor"
cp "$APPDIR/node_modules/markdown-it/dist/markdown-it.min.js" "$STAGE/html/vendor/markdown-it.min.js"

# 只安装运行依赖；Electron 与 packager 属于构建依赖，不进入 stage。
(cd "$STAGE" && npm ci --omit=dev --ignore-scripts --no-audit --no-fund)
[ -f "$STAGE/node_modules/markdown-it/dist/markdown-it.min.js" ] || { echo "markdown-it 运行时依赖缺失" >&2; exit 1; }
# 发行包 package.json 不保留构建期依赖声明。
node -e "const fs=require('fs');const p='$STAGE/package.json';const j=JSON.parse(fs.readFileSync(p,'utf8'));delete j.devDependencies;fs.writeFileSync(p,JSON.stringify(j,null,2)+'\n');"

# 一并保存运行依赖的真实许可证原文，不只留外部链接。
mkdir -p "$STAGE/licenses"
for dep in "$STAGE/node_modules"/*/; do
  [ -d "$dep" ] || continue
  name="$(basename "$dep")"
  mkdir -p "$STAGE/licenses/$name"
  find "$dep" -maxdepth 1 -type f \( -iname 'LICENSE*' -o -iname 'COPYING*' \) -exec cp {} "$STAGE/licenses/$name/" \;
done

# 静态门禁：源码中不允许出现开发机绝对路径、旧服务端口、密钥环境变量或源码路径。
if grep -R -n -E '/Users/|/home/|/opt/homebrew|47831|OPENAI_API_KEY|chatbranch\.py' \
    "$STAGE/src" "$STAGE/html" "$STAGE/package.json" "$STAGE/THIRD_PARTY_NOTICES.md" \
    "$DESKTOP/helper/KeychainHelper.swift"; then
  echo "错误：待打包内容含禁止的路径或配置" >&2
  exit 1
fi

say "4/8 打包 Electron .app（仅 ${PKG_ARCH}，不宣称 Universal）"
ICON_ICNS="$DESKTOP/assets/Twig.icns"
[ -f "$ICON_ICNS" ] || { echo "错误：缺少应用图标 $ICON_ICNS" >&2; exit 1; }
[ ! -e "$DIST" ] || { echo "拒绝覆盖已有产物目录：$DIST" >&2; exit 1; }
mkdir -p "$DIST"
"$APPDIR/node_modules/.bin/electron-packager" "$STAGE" Twig \
  --platform=darwin --arch="$PKG_ARCH" \
  --electron-version="$ELECTRON_VERSION" \
  --app-version="$APP_VERSION" \
  --icon="$ICON_ICNS" \
  --extra-resource="$STAGE/bin/keychain-helper" \
  --out="$DIST" --overwrite
APP="$DIST/Twig-darwin-$PKG_ARCH/Twig.app"
[ -d "$APP" ] || { echo "打包失败：未找到 $APP" >&2; exit 1; }
[ -x "$APP/Contents/Resources/keychain-helper" ] || { echo "打包失败：Resources/keychain-helper 缺失或不可执行" >&2; exit 1; }
cmp -s "$ICON_ICNS" "$APP/Contents/Resources/electron.icns" || { echo "打包失败：Resources/electron.icns 未替换为 Twig.icns" >&2; exit 1; }

say "5/8 保留 Electron/Chromium 与运行依赖许可证并 ad-hoc 签名（无 Developer ID 证书，未公证）"
cp "$APPDIR/node_modules/electron/LICENSE" "$APP/Contents/Resources/LICENSE.electron.txt"
cp "$APPDIR/node_modules/electron/dist/LICENSES.chromium.html" "$APP/Contents/Resources/LICENSES.chromium.html"
cp "$APPDIR/node_modules/electron/dist/version" "$APP/Contents/Resources/electron-version.txt"
mkdir -p "$APP/Contents/Resources/licenses"
cp -R "$STAGE/licenses/." "$APP/Contents/Resources/licenses/"
cp "$DESKTOP/THIRD_PARTY_NOTICES.md" "$APP/Contents/Resources/THIRD_PARTY_NOTICES.md"
cp "$DESKTOP/NOTICE.md" "$APP/Contents/Resources/NOTICE.txt"
codesign --force --sign - --identifier com.twig.keychain-helper "$APP/Contents/Resources/keychain-helper"
if codesign --force --deep --sign - "$APP"; then
  echo "ad-hoc 签名完成"
  SIGN_STATUS="ad-hoc signed"
else
  echo "警告：ad-hoc 签名失败，交付未签名 app" >&2
  SIGN_STATUS="unsigned"
fi

say "6/8 生成带 Applications 拖入入口和说明的 DMG"
mkdir -p "$DMGSTAGE"
cp -R "$APP" "$DMGSTAGE/"
ln -s /Applications "$DMGSTAGE/Applications"
cp "$DESKTOP/DMG_README.txt" "$DMGSTAGE/README.txt"
DMG="$DIST/Twig-$APP_VERSION-$PKG_ARCH.dmg"
hdiutil create -volname "Twig" -srcfolder "$DMGSTAGE" -ov -format UDZO "$DMG"

say "7/8 自检包内容"
# Ad-hoc signing needs no identity lookup or credential access.
{
  echo "Twig 构建信息"
  echo "build_date=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "arch=$PKG_ARCH (本机架构，非 Universal)"
  echo "macos=$(sw_vers -productVersion)"
  echo "electron=$ELECTRON_VERSION"
  echo "app_version=$APP_VERSION"
  echo "build_id=$BUILD_ID"
  echo "keychain_wait_ms=90000 (asynchronous)"
  echo "keychain_helper_identifier=com.twig.keychain-helper"
  echo "lock_sha256=$(shasum -a 256 "$APPDIR/package-lock.json" | awk '{print $1}')"
  echo "signature=$SIGN_STATUS"
  echo "notarization=none (无 Developer ID / 未公证)"
  echo "app_path=Twig-darwin-$PKG_ARCH/Twig.app"
  echo "dmg_path=Twig-$APP_VERSION-$PKG_ARCH.dmg"
} > "$DIST/BUILD_INFO.txt"

# 禁止内容不得进入 app 包；只允许 Electron 运行时与自有资源。
if find "$APP" -type f \( -name '*.log' -o -name '*.key' -o -name '*.pem' -o -name '.DS_Store' \) | grep -q .; then
  echo "错误：app 包中发现日志或凭证类文件" >&2
  exit 1
fi
if find "$APP" -type d -name '会话记录' | grep -q .; then
  echo "错误：app 包中不应包含会话记录目录" >&2
  exit 1
fi
if find "$APP" -type f | grep -q '/\.git/'; then
  echo "错误：app 包中发现 .git" >&2
  exit 1
fi
for required in \
  "$APP/Contents/Resources/keychain-helper" \
  "$APP/Contents/Resources/LICENSE.electron.txt" \
  "$APP/Contents/Resources/LICENSES.chromium.html" \
  "$APP/Contents/Resources/THIRD_PARTY_NOTICES.md" \
  "$APP/Contents/Resources/licenses/markdown-it/LICENSE"; do
  [ -f "$required" ] || { echo "错误：缺少随包文件 $required" >&2; exit 1; }
done
codesign --verify --deep --strict "$APP" >> "$DIST/BUILD_INFO.txt" 2>&1 || echo "codesign verify: ad-hoc 限制" >> "$DIST/BUILD_INFO.txt"
file "$APP/Contents/MacOS/Twig" >> "$DIST/BUILD_INFO.txt"
HELPER_MINOS="$(vtool -show "$APP/Contents/Resources/keychain-helper" | awk '/minos /{print $2; exit}')"
[ "$HELPER_MINOS" = "13.0" ] || { echo "错误：keychain-helper 最低 macOS 版本为 ${HELPER_MINOS:-unknown}，预期 13.0" >&2; exit 1; }
echo "keychain_helper_minos=$HELPER_MINOS" >> "$DIST/BUILD_INFO.txt"
echo "bundle_files=$(find "$APP" -type f | wc -l | tr -d ' ')" >> "$DIST/BUILD_INFO.txt"
echo "app_bytes=$(du -sk "$APP" | awk '{print $1*1024}')" >> "$DIST/BUILD_INFO.txt"
echo "dmg_bytes=$(stat -f%z "$DMG")" >> "$DIST/BUILD_INFO.txt"
echo "--- otool -L 主可执行 ---" >> "$DIST/BUILD_INFO.txt"
otool -L "$APP/Contents/MacOS/Twig" >> "$DIST/BUILD_INFO.txt" 2>&1 || true

say "8/8 生成使用相对路径的校验 manifest"
cd "$DIST"
shasum -a 256 \
  "Twig-$APP_VERSION-$PKG_ARCH.dmg" \
  "Twig-darwin-$PKG_ARCH/Twig.app/Contents/MacOS/Twig" \
  "Twig-darwin-$PKG_ARCH/Twig.app/Contents/Resources/app.asar" \
  "Twig-darwin-$PKG_ARCH/Twig.app/Contents/Resources/electron.icns" \
  "Twig-darwin-$PKG_ARCH/Twig.app/Contents/Resources/keychain-helper" \
  "Twig-darwin-$PKG_ARCH/Twig.app/Contents/Resources/LICENSE.electron.txt" \
  "Twig-darwin-$PKG_ARCH/Twig.app/Contents/Resources/LICENSES.chromium.html" \
  "Twig-darwin-$PKG_ARCH/Twig.app/Contents/Resources/THIRD_PARTY_NOTICES.md" \
  "BUILD_INFO.txt" \
  > manifest.sha256

cat "$DIST/BUILD_INFO.txt"
echo
cat "$DIST/manifest.sha256"
echo
echo "完成：$DMG"
