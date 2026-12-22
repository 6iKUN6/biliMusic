# BiliMusic 开发与发布指南

本文档面向参与本地开发、调试、打包与发版的开发者。普通用户安装使用请直接查看 [README.md](../README.md)。

---

## 🏗 Monorepo 架构

```text
biliMusic/
├── apps/
│   └── bilimusic/          # Tauri v2 四端统一应用（macOS / Windows / iOS / Android）
│       ├── src/            # React 19 + TypeScript + Tailwind CSS v4 前端
│       └── src-tauri/      # Tauri Rust 壳、托盘、迷你悬浮窗、热更新加载、本地诊断日志
├── native/
│   └── android/            # Android 原生扩展（媒体通知栏前台服务 & JS 桥接）
├── packages/
│   ├── ui/                 # @bili-music/ui — 基于 Radix/shadcn 理念的粉色主题组件库
│   └── shared/             # @bili-music/shared — 跨端共享 TS 类型与格式化工具
├── crates/
│   └── bili-core/          # 纯 Rust 核心库（WBI 签名、B站 API、本地代理、SQLite、热更新）
├── docs/
│   ├── screenshots/        # README 预览截图
│   └── DEVELOPMENT.md      # 本开发与发布指南
└── scripts/
    ├── mobile-setup.sh     # iOS / Android 交叉编译与权限一键初始化脚本
    └── patch-android-media.sh # Android 媒体通知服务与本地代理清流量补丁脚本
```

---

## 🚀 本地开发环境

### 环境要求
- **Node.js** >= 20 & **pnpm** >= 9
- **Rust**（`rustup stable`）
- **macOS**：需安装 Xcode Command Line Tools
  - 开发 iOS：需完整 Xcode + iOS Simulator
  - 开发 Android：需 Android Studio + Android SDK & NDK

### 启动桌面端（macOS / Windows）

```bash
pnpm install
pnpm tauri:dev
```

### 启动移动端（iOS / Android）

```bash
# 首次初始化交叉编译目标与移动端权限
pnpm mobile:setup

# 启动 iOS 模拟器
pnpm tauri:ios:dev

# 启动 Android 模拟器 / 真机
pnpm tauri:android:dev
```

### 本地校验与单测

```bash
# Rust 核心库单元测试 + 桌面端编译检查
cargo test -p bili-core
cargo check -p bili-music-desktop

# 前端类型检查与生产构建
pnpm --filter @bili-music/app build
```

---

## 📦 版本管理与发版流程

本项目遵循 [Semantic Versioning](https://semver.org/) 规范，提供**整包发布**与**纯前端热更新发布**两种模式：

### 1. 完整版本发布（含 Rust 基座 / 全平台安装包）
当修改了 Rust 代码（`crates/bili-core` 或 `apps/bilimusic/src-tauri`）或需要更新安装包时：

1. 同步更新以下三处版本号并补充 `CHANGELOG.md`：
   - `Cargo.toml`（`[workspace.package].version`）
   - `apps/bilimusic/src-tauri/tauri.conf.json`（`version`）
   - `apps/bilimusic/package.json`（`version`）
2. 提交并推送 Tag：
   ```bash
   git tag v0.1.1
   git push origin main --tags
   ```
3. GitHub Actions（`.github/workflows/release.yml`）会自动构建并上传：
   - **macOS**：`aarch64.dmg` + `x64.dmg`
   - **Windows**：`x64-setup.exe` + `x64_en-US.msi`
   - **Linux**：`amd64.deb` + `.rpm` + `.AppImage`（在 `ubuntu-22.04` 构建以兼容更低 glibc，独立容错不阻塞主发布）
   - **Android**：已 `zipalign` + `apksigner` 签名的 `android-arm64.apk`
   - **iOS**：未签名的 `ios-arm64-unsigned.ipa`（供 TrollStore / SideStore / AltStore 侧载，独立容错不阻塞主发布）
   - **热更新包**：`web-bundle.tar.gz` + `update.json`
4. 当上述全部平台构建成功后，`finalize-release` 任务会自动正式发布该 Release，并自动计算双架构 `.dmg` 的 SHA256 同步更新 [6iKUN6/homebrew-tap](https://github.com/6iKUN6/homebrew-tap) 的 `Casks/bilimusic.rb`，全程无需手动操作。

### 2. 纯前端快速热更新发布（30 秒内完成，用户免重装）
当**仅修改了前端 UI / 交互**、未改动 Rust 基座接口时：

1. 将代码推送到 `main`。
2. 打开 GitHub 仓库 → **Actions** → **Publish Web Hotfix** → 点击 **Run workflow**：
   - `tag`：填写新版本号（如 `v0.1.2`）
   - `min_native_version`：填写最低兼容基座版本（如 `0.1.1`）
   - `notes`：填写更新日志（会直接展示在应用内更新弹窗中）
3. CI 仅构建前端并自动推送 `web-bundle.tar.gz` 与 `update.json` 到独立的 `web-updates` 产物分支（**不会污染 GitHub Releases 页面**），全平台旧版用户打开应用即可在 3 秒内收到热更新弹窗，点击「立即热更新」无需重装即可生效。

---

## 🩺 本地诊断日志

应用不接入任何第三方遥测服务器。所有异常均仅记录在用户本机：
- **Rust Panic**：由 `src-tauri/src/diagnostics.rs` 的全局 `panic::set_hook` 自动写入 `<app_data_dir>/logs/diagnostics.log`（含完整堆栈、系统与版本号）。
- **前端异常**：由 `ErrorBoundary`、`window.onerror`、`unhandledrejection` 自动写入同一份本地日志。
- 用户可在「设置 → 复制本地诊断日志」一键复制，用于提交 GitHub Issues 排查问题。
