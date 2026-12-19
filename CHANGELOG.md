# Changelog

All notable changes to **BiliMusic** will be documented in this file.

## [0.1.0] - 2026-12-19

### Added
- **Monorepo & Design System**: pnpm + Cargo workspace with `@bili-music/ui` (Radix/shadcn-style pink theme component library), `@bili-music/shared`, and `crates/bili-core`.
- **Core Bilibili Audio Engine**: WBI signing, guest & QR login modes, BV/URL multi-part parsing, DASH audio proxy with Range seeking, official CDN fallback, client-side rate limiting, and optional local disk caching ("本地秒开").
- **Discovery & Library**: Daily music recommendations with pagination ("换一批"), real-time Bilibili search suggestions + SQLite search history, local playlists, Bilibili favorites sync, and favorite music artists ("音乐 UP 主") with dedicated artist pages.
- **Immersive Player**: Rotating vinyl CD with animated tonearm, sparse ambient danmaku overlay with toggle, official chapter skip (`view_points`) + per-track custom trim points, Bilibili related auto-continue playback, and one-click jump to original Bilibili video.
- **Desktop & Mobile Polish**: macOS menu bar tray with close-to-tray background playback, HIG squircle app icon, light/dark/system themes with circular reveal transition, and mobile floating translucent 3-Tab glass dock.
