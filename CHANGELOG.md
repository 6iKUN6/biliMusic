# Changelog

All notable changes to **BiliMusic** will be documented in this file.

## [0.1.7] - 2026-12-21

### Added
- **Mobile One-Tap Bilibili App Login**: Added a one-tap button on mobile to open the Bilibili App directly to the QR login authorization page (with automatic browser fallback).
- **Mobile Inertial Swipe Gestures & Android Back Stack**: Added pull-down dismiss on the fullscreen vinyl player, swipe-right dismiss on the queue drawer, left-edge swipe back on artist pages, and full Android back-button / gesture navigation stack handling.
- **Music Search Filter & Zero-Network Preference Reranking**: Added Music-only (`tids=3`) filter, official sort modes (综合 / 最多播放 / 最多收藏 / 最新发布), and local preference/music-signal reranking.
- **Dedicated `web-updates` Hotfix Branch**: Moved frontend hot-update hosting to an orphan `web-updates` branch so GitHub Releases stays clean with full multi-platform installers only.

### Fixed
- **Android Media Notification Progress & Cover Art**: Synced album cover Bitmap, track duration, real-time playback position, and interactive notification seekbar support in `BiliMusicMediaService`.
- **Drawer & Modal Mobile Safe Height**: Upgraded `Sheet` and `Modal` to `100dvh` with top/bottom safe-area spacing.
- **Vinyl Player UX Polish**: Raised danmaku z-index above the vinyl disc, collapsed track trim controls into a compact scissors button + modal, and cached/debounced related recommendations so sampling tracks keeps the list stable.

### Changed
- **Monorepo Restructure**: Renamed `apps/desktop` to `apps/bilimusic` (`@bili-music/app`) and extracted Android native extensions to `native/android/`.

## [0.1.6] - 2026-12-21

### Added
- **Bilibili AI / CC Subtitles as Synced Lyrics**: Tap the new `词` button in the fullscreen player to view auto-scrolling synced lyrics with tap-to-seek and one-click LRC copy.
- **Linux GStreamer AAC Dependencies**: Declared `gstreamer1.0-plugins-base`, `gstreamer1.0-plugins-good`, and `gstreamer1.0-libav` in `tauri.conf.json` (`deb` & `rpm`).
- **Skip Update Version**: Added a "跳过此版本（不再提示）" option in `UpdateModal` and suppressed automatic update popups in dev mode.

### Fixed
- **Hot-Update ACL Permissions**: Registered all 52 app commands in `tauri_build::AppManifest` and allowed `http://127.0.0.1:*/*` in `capabilities/default.json` so hot-updated bundles can invoke every Rust command cleanly.
- **Mobile Vinyl Player & Header Safe Area**: Fixed top clipping on the fullscreen vinyl player (`justify-start`), header safe-area wrapping, and narrow-screen button overflow.
- **Consistent Version Display**: Replaced all hardcoded version fallbacks with build-time `__APP_VERSION__` and added startup version fetch retry.

## [0.1.4] - 2026-12-21

### Added
- **Desktop Mini Floating Player**: Seamless single-window morphing into a draggable `368×86` always-on-top mini player on macOS & Windows with spinning cover, playback controls, pin toggle, and clickable progress bar.
- **Rich Desktop Tray Menu**: Live now-playing status, dynamic Play/Pause, Previous, Next, Mini Player toggle, Show Main Window, and Quit across macOS menu bar and Windows system tray.
- **Android Native Media Notification & Background Service**: Added `BiliMusicMediaService` (`FOREGROUND_SERVICE_MEDIA_PLAYBACK` + `Notification.MediaStyle`) for lock-screen and notification shade playback controls.
- **Developer Mode & Structured Diagnostics**: Moved diagnostic logs behind a Settings Developer Mode switch with a newest-first card viewer, per-entry copy, and auto-rotation (max 100 entries).
- **Search Pagination**: Added "Load More" pagination for Bilibili search results on both desktop and mobile.

### Fixed
- **Long Audio Stream Cutoff**: Removed total 20s request timeout from the audio proxy streaming client (`stream_http`) and added mid-track auto-resume + near-end auto-continue in `PlayerBar`.
- **Mobile Search Keyboard**: Automatically blur the search input and dismiss the soft keyboard upon submitting a search or picking a suggestion/history item.
- **Local Library Empty State**: Added proper empty state fallback on both mobile and desktop when no local playlists are present.

## [0.1.3] - 2026-12-21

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
