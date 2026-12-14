#!/bin/zsh
# Builds "Reel Studio.app" (native macOS window around the local editor) and installs it to ~/Applications.
# Run: zsh app/desktop/build.sh
set -euo pipefail
HERE="${0:A:h}"
ROOT="${HERE:h:h}"
BUILD="$HERE/build"
APP="$BUILD/Reel Studio.app"
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"

mkdir -p "$BUILD"
[[ -d "$APP" ]] && mv "$APP" "$BUILD/.old-$(date +%s).app"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"

echo "• Compiling"
swiftc -O -o "$APP/Contents/MacOS/Reel Studio" "$HERE/ReelStudio.swift" -framework AppKit -framework WebKit

echo "• Icon"
ICONSET="$BUILD/AppIcon.iconset"
mkdir -p "$ICONSET"
"$CHROME" --headless=new --disable-gpu --hide-scrollbars --window-size=1024,1024 \
  --default-background-color=00000000 --screenshot="$BUILD/icon-1024.png" "file://$HERE/icon.html" >/dev/null 2>&1
for s in 16 32 128 256 512; do
  sips -z $s $s "$BUILD/icon-1024.png" --out "$ICONSET/icon_${s}x${s}.png" >/dev/null
  sips -z $((s*2)) $((s*2)) "$BUILD/icon-1024.png" --out "$ICONSET/icon_${s}x${s}@2x.png" >/dev/null
done
iconutil -c icns "$ICONSET" -o "$APP/Contents/Resources/AppIcon.icns"

echo "• Info.plist"
cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>Reel Studio</string>
  <key>CFBundleDisplayName</key><string>Reel Studio</string>
  <key>CFBundleIdentifier</key><string>com.midnightpromptdiaries.reelstudio</string>
  <key>CFBundleExecutable</key><string>Reel Studio</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>1.1</string>
  <key>CFBundleVersion</key><string>2</string>
  <key>LSMinimumSystemVersion</key><string>12.0</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSHumanReadableCopyright</key><string>Midnight Prompt Diaries</string>
  <key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
  <key>ReelStudioRoot</key><string>$ROOT</string>
</dict></plist>
PLIST

echo "• Signing (ad-hoc, this Mac only)"
codesign --force --deep -s - "$APP"

echo "• Installing to ~/Applications"
mkdir -p "$HOME/Applications"
DEST="$HOME/Applications/Reel Studio.app"
[[ -d "$DEST" ]] && mv "$DEST" "$BUILD/.replaced-$(date +%s).app"
cp -R "$APP" "$DEST"
echo "Done: $DEST"
