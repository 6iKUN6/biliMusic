<p align="center">
  <img src="./apps/bilimusic/src/assets/logo-pink-white.png" width="108" height="108" alt="BiliMusic Logo" style="border-radius: 24px;" />
</p>

<h1 align="center">BiliMusic</h1>

<p align="center">
  把哔哩哔哩音乐视频当作原生 MP3 播放的轻量跨端音乐播放器<br />
  基于 <strong>Tauri v2 + React + Rust</strong> 构建 · 本地优先 · 零后端服务器
</p>

<p align="center">
  <a href="https://github.com/6iKUN6/biliMusic/releases"><img src="https://img.shields.io/github/v/release/6iKUN6/biliMusic?include_prereleases&color=fb7299&label=Download" alt="Download Latest Release" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-fb7299.svg" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/platform-macOS%20%7C%20Windows%20%7C%20Linux%20%7C%20iOS%20%7C%20Android-fb7299.svg" alt="Platforms" />
  <img src="https://img.shields.io/badge/stack-Tauri%20v2%20%2B%20React%20%2B%20Rust-18191c.svg" alt="Tech Stack" />
</p>

> **声明**：本项目为**非官方第三方开源项目**，与哔哩哔哩（Bilibili）官方无任何隶属或合作关系，仅用于个人学习与技术交流。

---

## ⬇️ 下载安装

### macOS 推荐：Homebrew 一键安装（免弹窗）

```bash
brew tap 6iKUN6/tap
brew install --cask --no-quarantine 6iKUN6/tap/bilimusic
```

> 自动区分 Apple Silicon (M 系列) 与 Intel 芯片，安装后直接打开无弹窗。若新版 Homebrew 提示未信任第三方 tap，先执行 `brew trust 6ikun6/tap` 即可。后续升级运行 `brew upgrade --cask --no-quarantine bilimusic`。

### 各平台安装包下载

| 平台 | 获取方式 | 说明 |
| :--- | :--- | :--- |
| **macOS** (Apple Silicon / Intel) | Homebrew（推荐）或 [Releases 下载 `.dmg`](https://github.com/6iKUN6/biliMusic/releases) | M 系列芯片选 `aarch64.dmg`，Intel 选 `x64.dmg`；手动下载首次打开见下方说明 |
| **Windows** (x64) | [前往 Releases 下载 `.exe` / `.msi`](https://github.com/6iKUN6/biliMusic/releases) | 无边框自绘窗口控制按钮；首次运行若弹出 SmartScreen 提示，点「更多信息 → 仍要运行」 |
| **Linux** (x64) | [前往 Releases 下载 `.deb` / `.rpm` / `.AppImage`](https://github.com/6iKUN6/biliMusic/releases) | 社区测试版；`.deb` / `.rpm` 已声明 GStreamer AAC 解码依赖，AppImage 需系统已装 `gstreamer1.0-libav` |
| **Android** (ARM64) | [前往 Releases 下载 `.apk`](https://github.com/6iKUN6/biliMusic/releases) | 下载后直接安装（需允许安装未知来源应用） |
| **iOS** (iPhone / iPad) | [前往 Releases 下载未签名 `.ipa`](https://github.com/6iKUN6/biliMusic/releases) | 需使用 TrollStore / SideStore / AltStore / Sideloadly 侧载安装，详见下方说明 |

<details>
<summary>iOS 未签名 `.ipa` 侧载安装说明（TrollStore / SideStore / AltStore / Sideloadly）</summary>

由于个人开源项目暂未购买 $99/年 Apple 开发者账号与 TestFlight，Releases 提供的是**未签名的 `BiliMusic-vX.Y.Z-ios-arm64-unsigned.ipa`**，不能直接在 Safari 中点击安装，请选择以下任一常见侧载方式：

- **TrollStore（巨魔商店，推荐）**：如果设备系统支持 TrollStore，下载 `.ipa` 后直接通过 TrollStore 永久安装，无 7 天续签限制。
- **SideStore / AltStore / Sideloadly / 爱思助手**：使用个人免费 Apple ID 自动重签安装（免费 Apple ID 受苹果限制：最多同时安装 3 个自签 App，每 7 天需续签一次；使用 SideStore 可在手机端自动续签）。
- **源码编译自签**：拥有 Mac 与 Xcode 的开发者也可直接拉取源码执行 `pnpm mobile:setup && pnpm tauri:ios:open` 在 Xcode 中使用个人账号真机运行。

</details>

<details>
<summary>手动下载 macOS `.dmg` 首次打开提示「已损坏」或「无法验证开发者」解决方法</summary>

由于个人开源项目暂未购买 $99/年 Apple 开发者证书，通过浏览器手动下载的安装包会被 macOS 标记隔离属性，并非文件损坏：

- **提示「已损坏，无法打开」（Apple Silicon M 系列常见）**：将 `BiliMusic.app` 拖入「应用程序」后在终端执行：
  ```bash
  xattr -cr /Applications/BiliMusic.app
  ```
- **提示「无法验证开发者」**：前往「系统设置 → 隐私与安全性」，在底部点击「仍要打开」。

</details>

---

## 📸 界面预览

<table>
  <tr>
    <td align="center" width="50%">
      <img src="./docs/screenshots/desktop-home.png" alt="桌面端主界面" />
      <br /><sub>桌面端 · 每日音乐推荐与浅色粉主题</sub>
    </td>
    <td align="center" width="50%">
      <img src="./docs/screenshots/desktop-vinyl.png" alt="黑胶唱片沉浸播放页" />
      <br /><sub>黑胶 CD 沉浸页 · 动态唱针与稀疏氛围弹幕</sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="./docs/screenshots/mobile-ios.png" width="280" alt="iOS 移动端预览" />
  <br /><sub>移动端 · 悬浮半透明毛玻璃 3-Tab Dock</sub>
</p>

---

## ✨ 核心特性

- **省流直出 DASH 音频**：不下载视频、不转码，Rust 本地代理直拉 B站 DASH 音频轨道，支持 `Range` 秒拖进度条、官方 CDN 自动回退与客户端防风控限流。
- **本地秒开（可控缓存）**：听过的曲目错峰后台落盘缓存，重听 0 网络秒开；可在设置页随时开关缓存或一键清理。
- **游客 / 登录双模式**：免登录即用（每日推荐、搜索、BV/链接解析、本地歌单、收藏音乐 UP 主）；扫码登录后解锁账号对应高音质、同步 B站个人收藏夹与个性化推荐。
- **默认纯只读，不污染原站**：歌单、单曲裁剪、UP 主收藏、搜索记录全部存储在本地 SQLite；同步 B站观看历史默认关闭，可在设置页按需开启。
- **B站特色听歌体验**：
  - 首页「每日音乐推荐」（支持换一批与一键播放全部）
  - 队列末尾跟随 B站算法「自动续播」（优先音乐分区并自动去重）
  - 旋转黑胶唱片沉浸播放页 + 动态唱针 + 稀疏半透明氛围弹幕（一键开关）
  - 官方分段看点（`view_points`）+ 本地单曲起止点裁剪，自动跳过片头片尾
  - 实时搜索联想提示 + 本地搜索记录
  - 浅色 / 深色 / 跟随系统 B站粉主题（圆形扩散切换动效）
  - macOS 菜单栏托盘常驻 + 关窗后台继续播歌 + 媒体键联动 + 一键跳转原站看视频
- **桌面端 + 移动端一套代码**：自适应桌面三栏布局与移动端悬浮半透明毛玻璃 3-Tab 胶囊 Dock。

---

## 🛠 参与开发与发版

想了解 Monorepo 架构、本地编译调试（macOS / Windows / iOS / Android）、CI 自动发版及前端热更新流程，请查阅开发文档：

👉 **[开发与发布指南（docs/DEVELOPMENT.md）](./docs/DEVELOPMENT.md)**

---

## ⚠️ 免责声明

本项目（BiliMusic）仅用于个人学习、技术研究与日常听歌效率工具交流：
- 本项目为非官方第三方纯本地客户端，**不提供任何音频托管、批量下载分发或商业服务**；
- 严格遵循账号自身权限，**不包含任何破解会员或绕过商业广告的功能**；
- 所有媒体元数据与音频流均实时来自哔哩哔哩公开接口，版权归原作者及哔哩哔哩平台所有；
- 请合理克制使用，遵守相关平台的服务条款与法律法规。

如果觉得这个项目对你有帮助，欢迎点一个 ⭐ **Star** 支持！

## 📄 开源协议

本项目基于 [MIT License](./LICENSE) 开源。
