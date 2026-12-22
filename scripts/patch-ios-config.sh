#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
TAURI_DIR="$ROOT_DIR/apps/bilimusic/src-tauri"
IOS_PLIST="$TAURI_DIR/gen/apple/bili-music-desktop_iOS/Info.plist"
TAURI_CONF="$TAURI_DIR/tauri.conf.json"

if [ ! -f "$IOS_PLIST" ]; then
  echo "Info.plist not found at $IOS_PLIST — run 'tauri ios init' first."
  exit 1
fi

python3 - "$IOS_PLIST" "$TAURI_CONF" <<'PY'
import json
import plistlib
import sys

plist_path, conf_path = sys.argv[1], sys.argv[2]

with open(conf_path, "r", encoding="utf-8") as f:
    conf = json.load(f)
app_version = conf.get("version")

with open(plist_path, "rb") as f:
    plist = plistlib.load(f)

# 1. Allow cleartext local networking for the embedded 127.0.0.1 AudioProxy
ats = plist.get("NSAppTransportSecurity")
if not isinstance(ats, dict):
    ats = {}
ats["NSAllowsLocalNetworking"] = True
plist["NSAppTransportSecurity"] = ats

# 2. Declare background audio playback mode
bg_modes = plist.get("UIBackgroundModes")
if not isinstance(bg_modes, list):
    bg_modes = []
if "audio" not in bg_modes:
    bg_modes.append("audio")
plist["UIBackgroundModes"] = bg_modes

# 3. Allow opening Bilibili app URL scheme for one-tap mobile login
schemes = plist.get("LSApplicationQueriesSchemes")
if not isinstance(schemes, list):
    schemes = []
if "bilibili" not in schemes:
    schemes.append("bilibili")
plist["LSApplicationQueriesSchemes"] = schemes

# 4. Sync iOS bundle version with tauri.conf.json
if app_version:
    plist["CFBundleShortVersionString"] = str(app_version)
    plist["CFBundleVersion"] = str(app_version)

with open(plist_path, "wb") as f:
    plistlib.dump(plist, f, sort_keys=True)

print(
    f"Patched iOS Info.plist (version={app_version}, NSAllowsLocalNetworking=True, "
    "UIBackgroundModes=[audio], LSApplicationQueriesSchemes=[bilibili])."
)
PY
