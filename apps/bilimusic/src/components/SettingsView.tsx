import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Bug,
  Check,
  ChevronRight,
  Code2,
  Copy,
  DatabaseBackup,
  Download,
  DownloadCloud,
  ExternalLink,
  HardDrive,
  History,
  Loader2,
  LogIn,
  LogOut,
  Monitor,
  Palette,
  RotateCcw,
  Scissors,
  Sparkles,
  Star,
  Upload,
  Wifi,
  Zap,
} from 'lucide-react';
import {
  formatBytes,
  type AppVersionInfo,
  type CacheStats,
  type UpdateCheckResult,
} from '@bili-music/shared';
import { Avatar, Button, Modal, Switch } from '@bili-music/ui';
import { copyToClipboard } from '../lib/clipboard';
import { biliApi } from '../lib/tauri';
import {
  applyThemeMode,
  getStoredThemeMode,
  resolveTheme,
  subscribeThemeChange,
  type ThemeMode,
} from '../lib/theme';
import { usePlayerStore } from '../store/playerStore';
import { BrandLogo, type BrandLogoVariant } from './BrandLogo';
import { DiagnosticsModal } from './DiagnosticsModal';
import { LanSyncModal } from './LanSyncModal';

const GITHUB_REPO_URL = 'https://github.com/6iKUN6/biliMusic';

interface SettingsViewProps {
  logoVariant: BrandLogoVariant;
  onChangeLogoVariant: (v: BrandLogoVariant) => void;
  onOpenLogin: () => void;
  versionInfo: AppVersionInfo | null;
  availableUpdate: UpdateCheckResult | null;
  onUpdateChecked: (result: UpdateCheckResult) => void;
  onOpenUpdateModal: () => void;
}

export function SettingsView({
  logoVariant,
  onChangeLogoVariant,
  onOpenLogin,
  versionInfo,
  availableUpdate,
  onUpdateChecked,
  onOpenUpdateModal,
}: SettingsViewProps) {
  const {
    user,
    syncBiliHistory,
    autoContinueBili,
    autoSkipIntroOutro,
    localAudioCache,
    bootstrap,
    setSyncBiliHistory,
    setAutoContinueBili,
    setAutoSkipIntroOutro,
    setLocalAudioCache,
    logout,
  } = usePlayerStore();

  const [cacheStats, setCacheStats] = useState<CacheStats>({ fileCount: 0, totalBytes: 0 });
  const [clearingCache, setClearingCache] = useState(false);
  const [themeMode, setThemeMode] = useState<ThemeMode>(getStoredThemeMode);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateStatusMsg, setUpdateStatusMsg] = useState<string | null>(null);
  const [rollingBack, setRollingBack] = useState(false);
  const [developerMode, setDeveloperMode] = useState(false);
  const [diagModalOpen, setDiagModalOpen] = useState(false);
  const [diagCount, setDiagCount] = useState<number | null>(null);
  const [localVersionInfo, setLocalVersionInfo] = useState<AppVersionInfo | null>(versionInfo);
  const [backupModalOpen, setBackupModalOpen] = useState(false);
  const [lanSyncModalOpen, setLanSyncModalOpen] = useState(false);
  const [backupText, setBackupText] = useState('');
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupCopied, setBackupCopied] = useState(false);
  const [backupStatus, setBackupStatus] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const backupFileInputRef = useRef<HTMLInputElement>(null);

  const effectiveVersionInfo = versionInfo ?? localVersionInfo;
  const displayVersion = effectiveVersionInfo?.webVersion ?? __APP_VERSION__;

  useEffect(() => {
    if (versionInfo) {
      setLocalVersionInfo(versionInfo);
      return;
    }
    void biliApi
      .getAppVersionInfo()
      .then((info) => setLocalVersionInfo(info))
      .catch(() => {});
  }, [versionInfo]);

  useEffect(() => {
    void biliApi
      .getSetting('developer_mode')
      .then((v) => {
        const enabled = v === 'true';
        setDeveloperMode(enabled);
        if (enabled) {
          void biliApi
            .listDiagnosticLogs()
            .then((list) => setDiagCount(list.length))
            .catch(() => {});
        }
      })
      .catch(() => {});
  }, []);

  const handleToggleDeveloperMode = async (enabled: boolean) => {
    setDeveloperMode(enabled);
    try {
      await biliApi.setSetting('developer_mode', enabled ? 'true' : 'false');
      if (enabled) {
        const list = await biliApi.listDiagnosticLogs();
        setDiagCount(list.length);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    return subscribeThemeChange((mode) => {
      setThemeMode(mode);
    });
  }, []);

  const handleToggleFollowSystem = (follow: boolean) => {
    if (follow) {
      applyThemeMode('system');
      setThemeMode('system');
    } else {
      const currentResolved = resolveTheme('system');
      const fixedMode: ThemeMode = currentResolved === 'bili-pink-dark' ? 'dark' : 'light';
      applyThemeMode(fixedMode);
      setThemeMode(fixedMode);
    }
  };

  const loadCacheStats = async () => {
    try {
      const stats = await biliApi.getAudioCacheStats();
      setCacheStats(stats);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void loadCacheStats();
  }, []);

  const handleClearCache = async () => {
    if (cacheStats.fileCount === 0 || clearingCache) return;
    setClearingCache(true);
    try {
      await biliApi.clearLocalAudioCache();
      await loadCacheStats();
    } finally {
      setClearingCache(false);
    }
  };

  return (
    <div className="mx-auto max-w-xl space-y-5 pb-6">
      {/* Account Profile Card */}
      <div className="overflow-hidden rounded-2xl border border-[var(--bm-border)] bg-[var(--bm-bg-elevated)]">
        <div
          onClick={() => !user && onOpenLogin()}
          className={`flex items-center justify-between gap-3 px-4 py-3.5 ${
            !user ? 'cursor-pointer active:bg-[var(--bm-bg-hover)]' : ''
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <Avatar src={user?.face} alt={user?.uname} size="lg" />
            <div className="min-w-0">
              <p className="truncate text-[15px] font-semibold text-[var(--bm-text-primary)]">
                {user ? user.uname : '游客模式'}
              </p>
              <p className="mt-0.5 truncate text-xs text-[var(--bm-text-muted)]">
                {user
                  ? user.vipStatus > 0
                    ? '哔哩哔哩大会员 · 高音质已解锁'
                    : '已登录哔哩哔哩账号'
                  : '登录以同步收藏夹与解锁高音质'}
              </p>
            </div>
          </div>

          {user ? (
            <button
              type="button"
              onClick={() => void logout()}
              className="inline-flex items-center gap-1 rounded-full bg-[var(--bm-bg-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--bm-text-secondary)] transition-colors hover:text-[var(--bm-danger)] cursor-pointer shrink-0"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>退出</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenLogin}
              className="inline-flex items-center gap-1 rounded-full bg-[var(--bm-brand)] px-3.5 py-1.5 text-xs font-semibold text-white shadow-[var(--bm-shadow-brand)] cursor-pointer shrink-0 active:scale-95 transition-transform"
            >
              <LogIn className="h-3.5 w-3.5" />
              <span>登录</span>
            </button>
          )}
        </div>
      </div>

      {/* Group 1: Playback */}
      <SettingsGroup title="播放与推荐">
        <SettingsItem
          icon={<Sparkles className="h-4 w-4" strokeWidth={2} />}
          title="B站推荐自动续播"
          subtitle="队尾自动跟随 B站算法续播下一首"
          right={
            <Switch
              checked={autoContinueBili}
              onCheckedChange={(v) => void setAutoContinueBili(v)}
              aria-label="B站推荐自动续播"
            />
          }
        />
        <SettingsItem
          icon={<Scissors className="h-4 w-4" strokeWidth={2} />}
          title="跳过片头与片尾"
          subtitle="识别官方分段及单曲自定义裁剪点"
          right={
            <Switch
              checked={autoSkipIntroOutro}
              onCheckedChange={(v) => void setAutoSkipIntroOutro(v)}
              aria-label="跳过片头与片尾"
            />
          }
        />
      </SettingsGroup>

      {/* Group 2: Privacy */}
      <SettingsGroup title="隐私与同步">
        <SettingsItem
          icon={<History className="h-4 w-4" strokeWidth={2} />}
          title="同步到 B站历史记录"
          subtitle="默认关闭，避免听歌刷屏原站历史"
          right={
            <Switch
              checked={syncBiliHistory}
              onCheckedChange={(v) => void setSyncBiliHistory(v)}
              aria-label="同步到 B站历史记录"
            />
          }
        />
      </SettingsGroup>

      {/* Group 3: Storage & Appearance */}
      <SettingsGroup title="存储与外观">
        <SettingsItem
          icon={<Monitor className="h-4 w-4" strokeWidth={2} />}
          title="主题跟随系统"
          subtitle="自动适配设备的浅色与深色外观"
          right={
            <Switch
              checked={themeMode === 'system'}
              onCheckedChange={handleToggleFollowSystem}
              aria-label="主题跟随系统"
            />
          }
        />
        <SettingsItem
          icon={<Zap className="h-4 w-4" strokeWidth={2} />}
          title="本地音频缓存（本地秒开）"
          subtitle="听过的歌后台落盘，重听免拉流零延迟"
          right={
            <Switch
              checked={localAudioCache}
              onCheckedChange={(v) => void setLocalAudioCache(v)}
              aria-label="本地音频缓存"
            />
          }
        />
        <SettingsItem
          icon={<HardDrive className="h-4 w-4" strokeWidth={2} />}
          title="清理音频缓存"
          subtitle={`已缓存 ${cacheStats.fileCount} 首 · ${formatBytes(cacheStats.totalBytes)}`}
          onClick={cacheStats.fileCount > 0 ? () => void handleClearCache() : undefined}
          right={
            <span
              className={`text-xs font-medium ${
                cacheStats.fileCount > 0
                  ? 'text-[var(--bm-brand)]'
                  : 'text-[var(--bm-text-muted)]'
              }`}
            >
              {clearingCache ? '清理中...' : cacheStats.fileCount > 0 ? '清理' : '暂无缓存'}
            </span>
          }
        />
        <SettingsItem
          icon={<Wifi className="h-4 w-4" strokeWidth={2} />}
          title="局域网多端同步"
          subtitle="同 Wi-Fi 下扫码或输入 4 位同步码，一键同步歌单、收藏 UP 主与播放历史"
          onClick={() => setLanSyncModalOpen(true)}
          right={<ChevronRight className="h-4 w-4 text-[var(--bm-text-muted)]" />}
        />
        <SettingsItem
          icon={<DatabaseBackup className="h-4 w-4" strokeWidth={2} />}
          title="数据备份与恢复"
          subtitle="导出 / 导入本地歌单、收藏的 UP 主、播放历史与裁剪设置，防止重装或换设备丢失"
          onClick={() => {
            setBackupStatus(null);
            setBackupCopied(false);
            setBackupModalOpen(true);
          }}
          right={<ChevronRight className="h-4 w-4 text-[var(--bm-text-muted)]" />}
        />
        <SettingsItem
          icon={<Palette className="h-4 w-4" strokeWidth={2} />}
          title="品牌 Logo 配色"
          subtitle={logoVariant === 'pink-white' ? '当前：粉底白线' : '当前：白底粉线'}
          onClick={() =>
            onChangeLogoVariant(logoVariant === 'pink-white' ? 'white-pink' : 'pink-white')
          }
          right={
            <div className="flex items-center gap-1.5">
              <BrandLogo
                variant={logoVariant}
                size="sm"
                className="h-6 w-6 rounded-md p-0.5"
              />
              <ChevronRight className="h-4 w-4 text-[var(--bm-text-muted)]" />
            </div>
          }
        />
      </SettingsGroup>

      {/* Group 4: Open Source & Support */}
      <SettingsGroup title="开源与更新">
        <SettingsItem
          icon={<DownloadCloud className="h-4 w-4" strokeWidth={2} />}
          title="检查更新"
          subtitle={
            updateStatusMsg
              ? updateStatusMsg
              : availableUpdate?.hasUpdate
                ? `发现新版本 v${availableUpdate.latestVersion}（${
                    availableUpdate.updateKind === 'web' ? '支持应用内热更新' : '完整安装包'
                  }）`
                : effectiveVersionInfo?.isHotUpdated
                  ? `当前 v${effectiveVersionInfo.webVersion}（热更新 · 基座 v${effectiveVersionInfo.nativeVersion}）`
                  : `当前版本 v${displayVersion}`
          }
          onClick={async () => {
            if (checkingUpdate) return;
            if (availableUpdate?.hasUpdate) {
              onOpenUpdateModal();
              return;
            }
            setCheckingUpdate(true);
            setUpdateStatusMsg(null);
            try {
              const res = await biliApi.checkForUpdate();
              onUpdateChecked(res);
              if (res.hasUpdate) {
                onOpenUpdateModal();
              } else {
                setUpdateStatusMsg(`已是最新版本 (v${res.currentVersion})`);
              }
            } catch (err) {
              setUpdateStatusMsg(
                `检查失败：${err instanceof Error ? err.message : String(err)}`
              );
            } finally {
              setCheckingUpdate(false);
            }
          }}
          right={
            checkingUpdate ? (
              <Loader2 className="h-4 w-4 animate-spin text-[var(--bm-brand)]" />
            ) : availableUpdate?.hasUpdate ? (
              <span className="rounded-full bg-[var(--bm-brand)] px-2 py-0.5 text-[11px] font-semibold text-white">
                有新版
              </span>
            ) : (
              <ChevronRight className="h-4 w-4 text-[var(--bm-text-muted)]" />
            )
          }
        />
        {effectiveVersionInfo?.isHotUpdated && (
          <SettingsItem
            icon={<RotateCcw className="h-4 w-4" strokeWidth={2} />}
            title="恢复内置前端版本"
            subtitle={`回退至安装包自带的 v${effectiveVersionInfo.nativeVersion}`}
            onClick={async () => {
              if (rollingBack) return;
              setRollingBack(true);
              try {
                await biliApi.rollbackWebUpdate();
              } finally {
                setRollingBack(false);
              }
            }}
            right={
              rollingBack ? (
                <Loader2 className="h-4 w-4 animate-spin text-[var(--bm-text-muted)]" />
              ) : (
                <ChevronRight className="h-4 w-4 text-[var(--bm-text-muted)]" />
              )
            }
          />
        )}
        <SettingsItem
          icon={<Code2 className="h-4 w-4" strokeWidth={2} />}
          title="开发者模式"
          subtitle="开启后可查看本地诊断日志、逐条复制堆栈与清理记录"
          right={
            <Switch
              checked={developerMode}
              onCheckedChange={(v) => void handleToggleDeveloperMode(v)}
            />
          }
        />
        {developerMode && (
          <SettingsItem
            icon={<Bug className="h-4 w-4" strokeWidth={2} />}
            title="诊断日志列表"
            subtitle={
              diagCount !== null
                ? `已记录 ${diagCount} 条本地异常日志 · 支持逐条查看与单独复制`
                : '查看本地异常与崩溃日志，支持逐条复制与清空'
            }
            onClick={() => setDiagModalOpen(true)}
            right={<ChevronRight className="h-4 w-4 text-[var(--bm-text-muted)]" />}
          />
        )}
        <SettingsItem
          icon={<Star className="h-4 w-4 fill-current" strokeWidth={1.8} />}
          title="开源项目地址 · GitHub"
          subtitle="如果 BiliMusic 对你有帮助，欢迎去点个 ⭐ Star 支持一下"
          onClick={() => void biliApi.openExternalUrl(GITHUB_REPO_URL)}
          right={<ExternalLink className="h-4 w-4 text-[var(--bm-text-muted)]" />}
        />
      </SettingsGroup>

      <p className="px-2 text-center text-[11px] text-[var(--bm-text-muted)]">
        BiliMusic v{displayVersion}
        {effectiveVersionInfo?.isHotUpdated ? ' · 热更新' : ''}
      </p>

      <DiagnosticsModal
        open={diagModalOpen}
        onClose={() => setDiagModalOpen(false)}
        versionInfo={effectiveVersionInfo}
        onLogsChanged={(count) => setDiagCount(count)}
      />

      <Modal
        open={backupModalOpen}
        onClose={() => setBackupModalOpen(false)}
        title="本地数据备份与恢复"
      >
        <div className="space-y-4">
          <p className="text-xs leading-relaxed text-[var(--bm-text-muted)]">
            包含本地歌单、收藏 UP 主、最近播放、单曲裁剪与设置（不含 B站登录 Cookie，安全可存备忘录或跨设备迁移）。
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              disabled={backupBusy}
              icon={<Download className="h-3.5 w-3.5" />}
              onClick={async () => {
                setBackupBusy(true);
                setBackupStatus(null);
                try {
                  const json = await biliApi.exportLocalBackup();
                  setBackupText(json);
                  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
                  a.href = url;
                  a.download = `bilimusic-backup-${dateStr}.json`;
                  document.body.appendChild(a);
                  a.click();
                  document.body.removeChild(a);
                  URL.revokeObjectURL(url);
                  setBackupStatus({
                    type: 'success',
                    message: '已生成备份文件（移动端若未自动保存，可直接点右侧「复制备份内容」存到备忘录）',
                  });
                } catch (err) {
                  setBackupStatus({
                    type: 'error',
                    message: err instanceof Error ? err.message : String(err),
                  });
                } finally {
                  setBackupBusy(false);
                }
              }}
            >
              导出 .json 文件
            </Button>
            <Button
              size="sm"
              variant="soft"
              disabled={backupBusy}
              icon={
                backupCopied ? (
                  <Check className="h-3.5 w-3.5" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )
              }
              onClick={async () => {
                setBackupBusy(true);
                setBackupStatus(null);
                try {
                  const json = await biliApi.exportLocalBackup();
                  setBackupText(json);
                  const ok = await copyToClipboard(json);
                  if (ok) {
                    setBackupCopied(true);
                    window.setTimeout(() => setBackupCopied(false), 2000);
                    setBackupStatus({
                      type: 'success',
                      message: '已复制备份 JSON 到剪贴板，可粘贴保存至备忘录或发送到新设备。',
                    });
                  } else {
                    setBackupStatus({
                      type: 'error',
                      message: '自动复制失败，请手动全选下方文本框中的内容复制。',
                    });
                  }
                } catch (err) {
                  setBackupStatus({
                    type: 'error',
                    message: err instanceof Error ? err.message : String(err),
                  });
                } finally {
                  setBackupBusy(false);
                }
              }}
            >
              {backupCopied ? '已复制备份' : '复制备份内容'}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={backupBusy}
              icon={<Upload className="h-3.5 w-3.5" />}
              onClick={() => backupFileInputRef.current?.click()}
            >
              从文件导入
            </Button>
            <input
              ref={backupFileInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                const reader = new FileReader();
                reader.onload = async () => {
                  const content = typeof reader.result === 'string' ? reader.result : '';
                  setBackupText(content);
                  setBackupBusy(true);
                  setBackupStatus(null);
                  try {
                    const summary = await biliApi.importLocalBackup(content);
                    await bootstrap();
                    setBackupStatus({
                      type: 'success',
                      message: `恢复成功：${summary.playlistsImported} 个歌单（${summary.tracksImported} 首）、${summary.artistsImported} 位 UP 主、${summary.historyImported} 条最近播放。`,
                    });
                  } catch (err) {
                    setBackupStatus({
                      type: 'error',
                      message: err instanceof Error ? err.message : String(err),
                    });
                  } finally {
                    setBackupBusy(false);
                  }
                };
                reader.readAsText(file);
              }}
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--bm-text-secondary)]">
              备份 JSON 内容（可在此粘贴文本后点击「从文本恢复」）
            </label>
            <textarea
              value={backupText}
              onChange={(e) => setBackupText(e.target.value)}
              rows={6}
              placeholder='粘贴之前导出的 BiliMusic 备份 JSON，例如 {"version": 1, ...}'
              className="w-full rounded-xl border border-[var(--bm-border)] bg-[var(--bm-bg-subtle)] p-3 font-mono text-[11px] leading-relaxed text-[var(--bm-text-primary)] placeholder:text-[var(--bm-text-muted)] focus:border-[var(--bm-brand)] focus:outline-none"
            />
          </div>

          {backupStatus && (
            <div
              className={`rounded-xl px-3 py-2 text-xs ${
                backupStatus.type === 'success'
                  ? 'border border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                  : 'border border-[var(--bm-danger-border)] bg-[var(--bm-danger-soft)] text-[var(--bm-danger)]'
              }`}
            >
              {backupStatus.message}
            </div>
          )}

          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setBackupModalOpen(false)}>
              关闭
            </Button>
            <Button
              size="sm"
              disabled={backupBusy || !backupText.trim()}
              onClick={async () => {
                setBackupBusy(true);
                setBackupStatus(null);
                try {
                  const summary = await biliApi.importLocalBackup(backupText);
                  await bootstrap();
                  setBackupStatus({
                    type: 'success',
                    message: `恢复成功：${summary.playlistsImported} 个歌单（${summary.tracksImported} 首）、${summary.artistsImported} 位 UP 主、${summary.historyImported} 条最近播放。`,
                  });
                } catch (err) {
                  setBackupStatus({
                    type: 'error',
                    message: err instanceof Error ? err.message : String(err),
                  });
                } finally {
                  setBackupBusy(false);
                }
              }}
            >
              {backupBusy ? '处理中...' : '从文本恢复'}
            </Button>
          </div>
        </div>
      </Modal>

      <LanSyncModal open={lanSyncModalOpen} onClose={() => setLanSyncModalOpen(false)} />
    </div>
  );
}

function SettingsGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-1.5">
      <h3 className="px-3 text-[11px] font-semibold tracking-wide text-[var(--bm-text-muted)]">
        {title}
      </h3>
      <div className="overflow-hidden rounded-2xl border border-[var(--bm-border)] bg-[var(--bm-bg-elevated)] [&>*:not(:last-child)]:relative [&>*:not(:last-child)]:after:absolute [&>*:not(:last-child)]:after:bottom-0 [&>*:not(:last-child)]:after:left-[54px] [&>*:not(:last-child)]:after:right-0 [&>*:not(:last-child)]:after:h-px [&>*:not(:last-child)]:after:bg-[var(--bm-border)]">
        {children}
      </div>
    </section>
  );
}

function SettingsItem({
  icon,
  title,
  subtitle,
  right,
  onClick,
}: {
  icon: ReactNode;
  title: string;
  subtitle?: string;
  right?: ReactNode;
  onClick?: () => void;
}) {
  return (
    <div
      onClick={onClick}
      className={`flex min-h-[54px] items-center justify-between gap-3 px-4 py-2.5 transition-colors ${
        onClick ? 'cursor-pointer hover:bg-[var(--bm-bg-hover)] active:bg-[var(--bm-bg-hover)]' : ''
      }`}
    >
      <div className="flex min-w-0 items-center gap-3">
        <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--bm-brand-soft)] text-[var(--bm-brand)]">
          {icon}
        </span>
        <div className="min-w-0">
          <p className="truncate text-[13.5px] font-medium text-[var(--bm-text-primary)] leading-snug">
            {title}
          </p>
          {subtitle && (
            <p className="mt-0.5 truncate text-[11px] text-[var(--bm-text-muted)] leading-snug">
              {subtitle}
            </p>
          )}
        </div>
      </div>
      {right && <div className="shrink-0">{right}</div>}
    </div>
  );
}
