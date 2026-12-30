# Changelog

All notable changes to **BiliMusic** will be documented in this file.

## [0.2.3] - 2026-12-30

### Added
- **True 3-Slide Short-Video Vertical Swipe Player**: Redesigned the mobile fullscreen player into a 3-slide vertical viewport (`prev / current / next`) with 1:1 finger tracking and full-viewport snap transitions for effortless short-video-style track switching.
- **3-Piece Centered Floating Islands TabBar**: Upgraded mobile bottom navigation into three separated liquid-glass floating islands (`[Discover]` — `(Centered Vinyl Disc with SVG progress ring & glow)` — `[Library]`).
- **Right-Edge Related Drawer Trigger & Smooth Transitions**: Moved mobile related recommendations trigger to a right-middle edge arrow button, added smooth enter/exit animations for `Sheet`, `Modal`, and the fullscreen player, and added CoverArt fade-in loading.
- **Silent Auto Web Hot-Updates & Auto-Versioning CI**: Frontend hot-updates now download silently in the background with a non-blocking apply banner (auto-applying on next launch), and `Publish Web Hotfix` now auto-resolves the next patch version and `min_native_version` when left blank.

### Fixed
- **Hot-Update Cold-Start Fallback Race**: Added `on_page_load` redirect in Rust (`lib.rs`) plus a frontend origin check so cold-starting the app never falls back to the stale built-in frontend when a newer hot-update is active.
- **Native Mobile Tactile Polish**: Disabled WebView tap highlight blocks, overscroll bounce, and accidental text selection on non-input UI elements.

## [0.2.1] - 2026-12-24

### Added
- **Personalized Non-Repeating Home Recommendations**: Replaced static music ranking slices with randomized `archive/related` recommendations seeded from recent play history/playlists (for logged-in & active users) mixed with randomized music sub-region dynamic feeds (`dynamic/region`) and daily deduplication so every refresh and new day stays fresh.
- **Artist Page Pagination & Keyword Search**: Added `keyword` filtering and "Load More" pagination to artist video lists (`x/space/wbi/arc/search`).
- **Redesigned Mobile Header & Single-Layer Circular Vinyl TabBar**: Moved user avatar to top-left and Settings button to top-right; replaced the stacked mobile mini player bar with an embedded center spinning vinyl disc (`MobileDiscDock`) featuring a live SVG progress ring (tap to expand, swipe left/right to skip, long-press to play/pause).
- **Mobile Player Swipe Gestures & Related Drawer**: Added left/right swipe on the vinyl/cover area to switch tracks, and moved mobile related recommendations into an on-demand swipe-up / tap `<Sheet>` drawer for a clean single-screen player layout.
- **In-App Volume Popover & Desktop Polish**: Added an interactive volume slider popover on the fullscreen player, hover/active favorite heart buttons on desktop track lists, and desktop keyboard shortcuts (`Space` to play/pause, `Alt+Left/Right` to skip).

### Fixed
- **Compact Quality Badge & Loop Button Focus**: Shortened audio quality badges (`192K`, `132K`, `64K`, `Hi-Res`, `杜比`) with `whitespace-nowrap` to prevent narrow-screen overflow, and cleared sticky focus/active highlight on the play-mode cycle button.

## [0.2.0] - 2026-12-22

### Added
- **LAN Multi-Device Sync (4-Digit Code + QR)**: Added zero-server local Wi-Fi sync with an ephemeral Axum server, UDP 4-digit pairing code auto-discovery, and QR code fallback to merge playlists, favorite artists, play history, track trims, and settings across devices (excludes Bilibili login cookies for safety).
- **Local Play History ("最近播放")**: Added SQLite `play_history` tracking (deduplicated, play-count aware, latest 200 tracks) with desktop sidebar & mobile library tabs, and integrated recent authors into zero-network local search reranking.
- **Local Backup & Restore**: Added JSON export/import and clipboard copy/paste backup in Settings so data survives reinstalls and device migrations.
- **Playback Resume ("断电续听")**: Persisted queue, current track index, playback mode, volume, playback rate, and track position across restarts.
- **Sleep Timer & Playback Speed**: Added `0.75x–2.0x` playback speed and `15 / 30 / 60 min / after track` sleep timer, neatly consolidated with track trim controls inside the player's top-right More Tools modal.
- **Playlist Management Upgrades**: Added playlist rename, in-playlist keyword filtering, and zero-extra-request one-click import of an entire Bilibili favorite folder into a local playlist (with lazy `cid` resolution on playback).
- **iOS Unsigned IPA & Linux Desktop CI**: Added automated unsigned `.ipa` sideload builds (with `NSAllowsLocalNetworking`, `UIBackgroundModes: audio`, and `bilibili` URL scheme) and Linux `.deb` / `.rpm` / `.AppImage` builds in Release CI, plus a manual Tencent COS sync workflow (`sync-cos.yml`).

### Fixed
- **Android Notification Tap Crash / Exit**: Enforced `launchMode="singleTask"` on `MainActivity`, switched notification intents to standard launcher task resume + `MediaSession.setSessionActivity`, avoided repeated `startForeground()` calls on progress updates, and downscaled album cover bitmaps to 320px to prevent Binder `TransactionTooLargeException`.
- **Android 13+/14+ Swipe-Back Gesture**: Migrated `MainActivity` to `OnBackPressedDispatcher` (`OnBackPressedCallback`) and disabled predictive back override so system edge-swipe cleanly unwinds player/search/views instead of backgrounding the app; added left-edge swipe-back on fullscreen vinyl player and search results.
- **Mobile External Links & Favorite Feedback**: Wired native Android `Intent.ACTION_VIEW` for opening Bilibili original videos and GitHub links, added filled-heart state + toast feedback when favoriting tracks, and exposed clickable artist / favorite-UP entry points across mobile search, favorites, history, and vinyl player.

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
