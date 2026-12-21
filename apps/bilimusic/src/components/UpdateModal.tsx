import { useState } from 'react';
import { Check, Copy, Download, ExternalLink, Loader2, Sparkles, Zap } from 'lucide-react';
import { formatBytes, type UpdateCheckResult } from '@bili-music/shared';
import { Button, Modal } from '@bili-music/ui';
import { biliApi } from '../lib/tauri';
import { copyToClipboard } from '../lib/clipboard';

interface UpdateModalProps {
  open: boolean;
  onClose: () => void;
  onSkipVersion?: (version: string) => void;
  update: UpdateCheckResult | null;
  platform: string;
}

const BREW_UPGRADE_CMD = 'brew upgrade --cask --no-quarantine bilimusic';

export function UpdateModal({
  open,
  onClose,
  onSkipVersion,
  update,
  platform,
}: UpdateModalProps) {
  const [installing, setInstalling] = useState(false);
  const [installError, setInstallError] = useState<string | null>(null);
  const [copiedBrew, setCopiedBrew] = useState(false);

  if (!update) return null;

  const isWebHotUpdate =
    update.updateKind === 'web' &&
    Boolean(update.webBundleUrl) &&
    Boolean(update.webBundleSha256);

  const handleHotUpdate = async () => {
    if (!update.webBundleUrl || !update.webBundleSha256) return;
    setInstalling(true);
    setInstallError(null);
    try {
      await biliApi.installWebUpdate({
        url: update.webBundleUrl,
        sha256: update.webBundleSha256,
        version: update.latestVersion,
        minNativeVersion: update.minNativeVersion || update.nativeVersion,
      });
      await biliApi.applyWebUpdate();
    } catch (err) {
      setInstallError(err instanceof Error ? err.message : String(err));
      setInstalling(false);
    }
  };

  const handleCopyBrew = async () => {
    const ok = await copyToClipboard(BREW_UPGRADE_CMD);
    if (ok) {
      setCopiedBrew(true);
      setTimeout(() => setCopiedBrew(false), 2000);
    }
  };

  return (
    <Modal
      open={open}
      onClose={installing ? () => {} : onClose}
      title={`发现新版本 v${update.latestVersion}`}
    >
      <div className="space-y-4">
        <p className="text-xs text-[var(--bm-text-muted)]">
          当前版本 v{update.currentVersion}（原生基座 v{update.nativeVersion}）
        </p>
        {/* Update kind badge */}
        <div className="flex flex-wrap items-center gap-2">
          {isWebHotUpdate ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bm-brand-soft)] px-3 py-1 text-xs font-semibold text-[var(--bm-brand)]">
              <Zap className="h-3.5 w-3.5" />
              应用内前端热更新 · 免重装
              {update.webBundleSize ? ` · ${formatBytes(update.webBundleSize)}` : ''}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bm-bg-hover)] px-3 py-1 text-xs font-semibold text-[var(--bm-text-secondary)]">
              <Sparkles className="h-3.5 w-3.5 text-[var(--bm-brand)]" />
              完整安装包更新（含原生基座升级）
            </span>
          )}
        </div>

        {/* Changelog */}
        <div className="max-h-48 overflow-y-auto rounded-xl border border-[var(--bm-border)] bg-[var(--bm-bg-surface)] p-3.5 text-xs leading-relaxed text-[var(--bm-text-secondary)] whitespace-pre-wrap">
          {update.notes || '包含体验优化与问题修复，建议更新至最新版本。'}
        </div>

        {/* macOS Homebrew hint for native updates */}
        {!isWebHotUpdate && platform === 'macos' && (
          <div className="rounded-xl border border-[var(--bm-border)] bg-[var(--bm-bg-surface)] p-3 space-y-1.5">
            <p className="text-[11px] font-medium text-[var(--bm-text-muted)]">
              macOS Homebrew 一键升级（免弹窗）
            </p>
            <div className="flex items-center gap-2">
              <code className="flex-1 truncate rounded-lg bg-[var(--bm-bg-elevated)] px-2.5 py-1.5 text-[11px] text-[var(--bm-text-primary)]">
                {BREW_UPGRADE_CMD}
              </code>
              <button
                type="button"
                onClick={() => void handleCopyBrew()}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[var(--bm-border)] bg-[var(--bm-bg-elevated)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--bm-text-secondary)] hover:text-[var(--bm-text-primary)] cursor-pointer"
              >
                {copiedBrew ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                    已复制
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    复制
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        {installError && (
          <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-500">
            更新失败：{installError}
          </div>
        )}

        {/* Actions */}
        <div className="flex items-center justify-between gap-2 pt-1">
          {onSkipVersion ? (
            <button
              type="button"
              disabled={installing}
              onClick={() => {
                onSkipVersion(update.latestVersion);
                onClose();
              }}
              className="text-xs text-[var(--bm-text-muted)] transition-colors hover:text-[var(--bm-text-primary)] disabled:opacity-40 cursor-pointer"
            >
              跳过此版本（不再提示）
            </button>
          ) : (
            <span />
          )}
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={onClose} disabled={installing}>
              稍后再说
            </Button>
            {isWebHotUpdate ? (
              <Button
                variant="primary"
                size="sm"
                onClick={() => void handleHotUpdate()}
                disabled={installing}
              >
                {installing ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    正在下载并校验...
                  </>
                ) : (
                  <>
                    <Download className="h-3.5 w-3.5" />
                    立即热更新
                  </>
                )}
              </Button>
            ) : (
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  void biliApi.openExternalUrl(update.releaseUrl);
                  onClose();
                }}
              >
                <ExternalLink className="h-3.5 w-3.5" />
                前往 Releases 下载
              </Button>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
