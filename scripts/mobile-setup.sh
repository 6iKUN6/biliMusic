#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
APP_DIR="$ROOT_DIR/apps/bilimusic"
TAURI_DIR="$APP_DIR/src-tauri"

echo "==> [1/4] Configuring Rustup toolchain & mobile cross-compile targets..."
if ! command -v rustup >/dev/null 2>&1; then
  echo "Error: rustup not found. Please install it first: curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh"
  exit 1
fi

rustup toolchain install stable
rustup default stable
rustup target add \
  aarch64-apple-ios \
  aarch64-apple-ios-sim \
  x86_64-apple-ios \
  aarch64-linux-android \
  armv7-linux-androideabi \
  x86_64-linux-android

echo "==> [2/4] Detecting Android SDK / NDK..."
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
if [ -d "$ANDROID_HOME/ndk" ]; then
  LATEST_NDK="$(ls "$ANDROID_HOME/ndk" | sort -V | tail -n 1)"
  export NDK_HOME="$ANDROID_HOME/ndk/$LATEST_NDK"
  echo "Found ANDROID_HOME=$ANDROID_HOME"
  echo "Found NDK_HOME=$NDK_HOME"
else
  echo "Warning: Android NDK not found under $ANDROID_HOME/ndk (skipping Android init if missing)"
fi

echo "==> [3/4] Initializing Tauri iOS & Android projects..."
cd "$APP_DIR"
if [ ! -d "$TAURI_DIR/gen/apple" ]; then
  ./node_modules/.bin/tauri ios init
else
  echo "iOS project already initialized at src-tauri/gen/apple"
fi

if [ -n "${NDK_HOME:-}" ]; then
  if [ ! -d "$TAURI_DIR/gen/android" ]; then
    ./node_modules/.bin/tauri android init
  else
    echo "Android project already initialized at src-tauri/gen/android"
  fi
fi

echo "==> [4/4] Patching mobile permissions (local audio proxy & iOS background audio)..."
IOS_PLIST="$TAURI_DIR/gen/apple/bili-music-desktop_iOS/Info.plist"
if [ -f "$IOS_PLIST" ]; then
  /usr/libexec/PlistBuddy -c "Add :NSAppTransportSecurity dict" "$IOS_PLIST" 2>/dev/null || true
  /usr/libexec/PlistBuddy -c "Set :NSAppTransportSecurity:NSAllowsLocalNetworking true" "$IOS_PLIST" 2>/dev/null \
    || /usr/libexec/PlistBuddy -c "Add :NSAppTransportSecurity:NSAllowsLocalNetworking bool true" "$IOS_PLIST"
  /usr/libexec/PlistBuddy -c "Add :UIBackgroundModes array" "$IOS_PLIST" 2>/dev/null || true
  /usr/libexec/PlistBuddy -c "Add :UIBackgroundModes:0 string audio" "$IOS_PLIST" 2>/dev/null || true
  echo "Patched iOS Info.plist (NSAllowsLocalNetworking + background audio)"
fi

ANDROID_MANIFEST="$TAURI_DIR/gen/android/app/src/main/AndroidManifest.xml"
if [ -f "$ANDROID_MANIFEST" ]; then
  if ! grep -q 'usesCleartextTraffic' "$ANDROID_MANIFEST"; then
    sed -i '' 's/<application/<application android:usesCleartextTraffic="true"/' "$ANDROID_MANIFEST"
    echo "Patched AndroidManifest.xml (usesCleartextTraffic=true for 127.0.0.1 audio proxy)"
  fi
fi

echo ""
echo "Mobile setup complete!"
echo "  - iOS Simulator:  pnpm tauri:ios:dev"
echo "  - Android Device: ANDROID_HOME=\$HOME/Library/Android/sdk NDK_HOME=${NDK_HOME:-<your-ndk>} pnpm tauri:android:dev"
