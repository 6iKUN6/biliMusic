#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
TAURI_DIR="$ROOT_DIR/apps/bilimusic/src-tauri"
NATIVE_ANDROID_DIR="$ROOT_DIR/native/android"
ANDROID_MAIN="$TAURI_DIR/gen/android/app/src/main"
PKG_DIR="$ANDROID_MAIN/java/com/bilimusic/desktop"
MANIFEST="$ANDROID_MAIN/AndroidManifest.xml"

if [ ! -f "$MANIFEST" ]; then
  echo "AndroidManifest.xml not found at $MANIFEST — run 'tauri android init' first."
  exit 1
fi

# 1. Copy native Foreground Service media notification & MainActivity JS bridge
mkdir -p "$PKG_DIR"
cp "$NATIVE_ANDROID_DIR/BiliMusicMediaService.kt" "$PKG_DIR/BiliMusicMediaService.kt"
cp "$NATIVE_ANDROID_DIR/MainActivity.kt" "$PKG_DIR/MainActivity.kt"

# 2. Write network_security_config.xml allowing cleartext loopback to local AudioProxy
mkdir -p "$ANDROID_MAIN/res/xml"
cat > "$ANDROID_MAIN/res/xml/network_security_config.xml" <<'XML'
<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
    <domain-config cleartextTrafficPermitted="true">
        <domain includeSubdomains="true">127.0.0.1</domain>
        <domain includeSubdomains="true">localhost</domain>
        <domain includeSubdomains="true">tauri.localhost</domain>
    </domain-config>
</network-security-config>
XML

# 3. Patch AndroidManifest.xml cleanly via Python (works identically on macOS & Linux)
python3 - "$MANIFEST" <<'PY'
import sys, re

path = sys.argv[1]
with open(path, "r", encoding="utf-8") as f:
    xml = f.read()

# Ensure cleartext traffic & networkSecurityConfig on <application>
if 'android:usesCleartextTraffic=' in xml:
    xml = re.sub(r'android:usesCleartextTraffic="[^"]*"', 'android:usesCleartextTraffic="true"', xml)
else:
    xml = xml.replace("<application", '<application android:usesCleartextTraffic="true"', 1)

if 'android:networkSecurityConfig=' not in xml:
    xml = xml.replace("<application", '<application android:networkSecurityConfig="@xml/network_security_config"', 1)

# Disable Android 14+ predictive back override so OnBackPressedCallback always intercepts swipe-back
if 'android:enableOnBackInvokedCallback=' in xml:
    xml = re.sub(r'android:enableOnBackInvokedCallback="[^"]*"', 'android:enableOnBackInvokedCallback="false"', xml)
else:
    xml = xml.replace("<application", '<application android:enableOnBackInvokedCallback="false"', 1)

# Ensure required foreground media & notification permissions
perms = [
    "android.permission.FOREGROUND_SERVICE",
    "android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK",
    "android.permission.POST_NOTIFICATIONS",
]
perm_lines = []
for p in perms:
    if p not in xml:
        perm_lines.append(f'    <uses-permission android:name="{p}" />')
if perm_lines:
    xml = xml.replace("<application", "\n".join(perm_lines) + "\n    <application", 1)

# Ensure MainActivity uses singleTask so tapping the media notification resumes
# the existing TauriActivity instead of recreating a second WebView/Rust instance
if 'android:launchMode=' in xml:
    xml = re.sub(r'android:launchMode="[^"]*"', 'android:launchMode="singleTask"', xml, count=1)
else:
    xml = xml.replace('<activity', '<activity android:launchMode="singleTask"', 1)

# Register BiliMusicMediaService inside <application>
service_decl = (
    '        <service\n'
    '            android:name=".BiliMusicMediaService"\n'
    '            android:foregroundServiceType="mediaPlayback"\n'
    '            android:exported="false" />\n'
)
if ".BiliMusicMediaService" not in xml:
    xml = xml.replace("</application>", service_decl + "    </application>", 1)

with open(path, "w", encoding="utf-8") as f:
    f.write(xml)
print("Patched AndroidManifest.xml with media notification service and loopback cleartext config.")
PY
