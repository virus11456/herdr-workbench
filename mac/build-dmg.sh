#!/bin/sh
# Usage: mac/build-dmg.sh downloads/herdr-workbench-<version>.zip <output folder>
# Wraps the released zip, unchanged, in an installer app on a disk image.
# The app is signed for this build only; it carries no Apple developer identity.
set -eu
root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
zip=$1 out=$2 name=$(basename "$1" .zip)
version=$(printf '%s' "$name" | sed -E 's/^herdr-workbench-([0-9.]+).*/\1/')
work=$(mktemp -d "${TMPDIR:-/tmp}/herdr-dmg.XXXXXX")
trap 'rm -rf "$work"' EXIT
app="$work/disk/安裝 Herdr.app/Contents"
mkdir -p "$app/MacOS" "$app/Resources" "$work/zip" "$work/icon.iconset" "$out"
unzip -q "$zip" -d "$work/zip"
mv "$work/zip/$name" "$app/Resources/herdr-workbench"
cp "$root/mac/launcher.sh" "$app/MacOS/install-herdr"
chmod 755 "$app/MacOS/install-herdr"
for size in 16 32 128 256 512; do
  sips -z $size $size "$root/web/icon-512.png" --out "$work/icon.iconset/icon_${size}x${size}.png" >/dev/null
done
iconutil -c icns "$work/icon.iconset" -o "$app/Resources/herdr.icns"
cat > "$app/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>dev.herdr.workbench-installer</string>
<key>CFBundleName</key><string>安裝 Herdr</string>
<key>CFBundleDisplayName</key><string>安裝 Herdr</string>
<key>CFBundleExecutable</key><string>install-herdr</string>
<key>CFBundleIconFile</key><string>herdr</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>$version</string>
<key>CFBundleVersion</key><string>$version</string>
<key>LSMinimumSystemVersion</key><string>12.0</string>
<key>LSArchitecturePriority</key><array><string>arm64</string><string>x86_64</string></array>
</dict></plist>
PLIST
plutil -lint "$app/Info.plist"
codesign --force --sign - "$work/disk/安裝 Herdr.app"
hdiutil create -quiet -volname Herdr -srcfolder "$work/disk" -format UDZO -ov "$out/$name.dmg"
(cd "$out" && shasum -a 256 "$name.dmg" | tee "$name.dmg.sha256")
