# Changelog

All notable changes to **BiliMusic** will be documented in this file.

## [0.1.2] - 2026-12-21

### Fixed
- **Android Release Audio Playback**: Fixed `AndroidManifest.xml` cleartext placeholder (`usesCleartextTraffic="${usesCleartextTraffic}"`) and added `network_security_config.xml` so Android release APKs can stream from the local `127.0.0.1` AudioProxy without `NotSupportedError`.
- **Android Adaptive App Icon**: Generated a 62% safe-zone padded brand icon (`logo-android-adaptive.png`) so the winking TV logo has balanced margins on all Android launcher shapes.
- **Mobile Bottom Safe Area & Scroll Clearance**: Replaced `h-full` with `min-h-full` and increased bottom safe-area scroll padding so bottom content is never obscured by the floating dock or mini-player.
- **WebView Clipboard Copy**: Added `execCommand('copy')` fallback so "Copy Diagnostic Log" and Homebrew copy buttons work reliably in WKWebView / WebView2 / Android WebView.

## [0.1.1] - 2026-12-21

### Added
- **In-App Frontend Hot Update & Version Check**: Automatic background check against GitHub Releases with smart routing between lightweight in-app web bundle hot updates (`web-bundle.tar.gz` + SHA-256 verification + instant reload + one-click rollback) and full native installer upgrades.
- **Zero-Server Local Diagnostics**: Global Rust `panic::set_hook` + React `ErrorBoundary` + global JS error capture persisted locally to `logs/diagnostics.log`, with a one-click copy diagnostic report button in Settings.
- **Windows Frameless Window Controls**: Custom minimize / maximize / close-to-tray controls on Windows/Linux desktop.
- **macOS Homebrew Tap**: Official `6iKUN6/homebrew-tap` support (`brew install --cask --no-quarantine 6iKUN6/tap/bilimusic`).

### Fixed
- **Windows Crash During Track Loading**: Fixed a Rust Tokio runtime panic triggered when `prefetch_audio` ran synchronously on the WebView UI thread; added playback request sequence guarding to prevent rapid-click race conditions.
- **Android APK Installation (`packageinfo is null`) & App Icon**: Signed release APKs with `zipalign` + `apksigner` and generated the BiliMusic brand icon in Android CI builds.

## [0.1.0] - 2026-12-19

### Added
- **Monorepo & Design System**: pnpm + Cargo workspace with `@bili-music/ui` (Radix/shadcn-style pink theme component library), `@bili-music/shared`, and `crates/bili-core`.
- **Core Bilibili Audio Engine**: WBI signing, guest & QR login modes, BV/URL multi-part parsing, DASH audio proxy with Range seeking, official CDN fallback, client-side rate limiting, and optional local disk caching ("本地秒开").
- **Discovery & Library**: Daily music recommendations with pagination ("换一批"), real-time Bilibili search suggestions + SQLite search history, local playlists, Bilibili favorites sync, and favorite music artists ("音乐 UP 主") with dedicated artist pages.
- **Immersive Player**: Rotating vinyl CD with animated tonearm, sparse ambient danmaku overlay with toggle, official chapter skip (`view_points`) + per-track custom trim points, Bilibili related auto-continue playback, and one-click jump to original Bilibili video.
- **Desktop & Mobile Polish**: macOS menu bar tray with close-to-tray background playback, HIG squircle app icon, light/dark/system themes with circular reveal transition, and mobile floating translucent 3-Tab glass dock.
