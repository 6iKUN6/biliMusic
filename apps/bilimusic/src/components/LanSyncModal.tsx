import { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  Download,
  Loader2,
  RefreshCw,
  Send,
  Wifi,
} from 'lucide-react';
import type { LanSyncSessionInfo } from '@bili-music/shared';
import { Button, Modal } from '@bili-music/ui';
import { copyToClipboard } from '../lib/clipboard';
import { biliApi } from '../lib/tauri';
import { usePlayerStore } from '../store/playerStore';

interface LanSyncModalProps {
  open: boolean;
  onClose: () => void;
}

type SyncTab = 'send' | 'receive';

export function LanSyncModal({ open, onClose }: LanSyncModalProps) {
  const bootstrap = usePlayerStore((s) => s.bootstrap);
  const [tab, setTab] = useState<SyncTab>('send');
  const [session, setSession] = useState<LanSyncSessionInfo | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [starting, setStarting] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  const [codeInput, setCodeInput] = useState('');
  const [urlInput, setUrlInput] = useState('');
  const [showAdvancedInput, setShowAdvancedInput] = useState(false);
  const [pulling, setPulling] = useState(false);
  const [receiveStatus, setReceiveStatus] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const startSession = useCallback(async () => {
    setStarting(true);
    setSendError(null);
    setCopiedUrl(false);
    try {
      const info = await biliApi.startLanSync();
      setSession(info);
      const img = await QRCode.toDataURL(info.url, {
        width: 220,
        margin: 1,
        color: { dark: '#18191C', light: '#FFFFFF' },
      });
      setQrDataUrl(img);
    } catch (err) {
      setSession(null);
      setQrDataUrl('');
      setSendError(err instanceof Error ? err.message : String(err));
    } finally {
      setStarting(false);
    }
  }, []);

  useEffect(() => {
    if (!open) {
      void biliApi.stopLanSync().catch(() => {});
      setSession(null);
      setQrDataUrl('');
      setSendError(null);
      setReceiveStatus(null);
      return;
    }

    if (tab === 'send') {
      void startSession();
    } else {
      void biliApi.stopLanSync().catch(() => {});
      setSession(null);
      setQrDataUrl('');
    }
  }, [open, tab, startSession]);

  useEffect(() => {
    return () => {
      void biliApi.stopLanSync().catch(() => {});
    };
  }, []);

  const handlePullByCode = async () => {
    const cleanCode = codeInput.replace(/\D/g, '').slice(0, 4);
    if (cleanCode.length !== 4 && !urlInput.trim()) {
      setReceiveStatus({
        type: 'error',
        message: '请输入对方屏幕上的 4 位数字同步码，或在下方粘贴扫码链接。',
      });
      return;
    }

    setPulling(true);
    setReceiveStatus(null);
    try {
      const targetInput = urlInput.trim() ? urlInput.trim() : cleanCode;
      const summary = await biliApi.pullLanSync(targetInput, cleanCode || undefined);
      await bootstrap();
      setReceiveStatus({
        type: 'success',
        message: `同步成功：已合并 ${summary.playlistsImported} 个歌单（${summary.tracksImported} 首）、${summary.artistsImported} 位 UP 主、${summary.historyImported} 条最近播放。`,
      });
      setCodeInput('');
      setUrlInput('');
    } catch (err) {
      setReceiveStatus({
        type: 'error',
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setPulling(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="局域网多端同步">
      <div className="space-y-4">
        <p className="text-xs leading-relaxed text-[var(--bm-text-muted)]">
          同一 Wi-Fi 下直接同步歌单、收藏 UP 主、最近播放、单曲裁剪与设置（不经过任何服务器，也不包含 B站登录态）。
        </p>

        {/* Mode Switcher */}
        <div className="grid grid-cols-2 rounded-xl border border-[var(--bm-border)] bg-[var(--bm-bg-subtle)] p-1">
          <button
            type="button"
            onClick={() => setTab('send')}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              tab === 'send'
                ? 'bg-[var(--bm-bg-elevated)] text-[var(--bm-brand)] shadow-sm'
                : 'text-[var(--bm-text-secondary)]'
            }`}
          >
            <Send className="h-3.5 w-3.5" />
            发送数据（本机）
          </button>
          <button
            type="button"
            onClick={() => setTab('receive')}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              tab === 'receive'
                ? 'bg-[var(--bm-bg-elevated)] text-[var(--bm-brand)] shadow-sm'
                : 'text-[var(--bm-text-secondary)]'
            }`}
          >
            <Download className="h-3.5 w-3.5" />
            接收数据（拉取）
          </button>
        </div>

        {tab === 'send' ? (
          <div className="space-y-3.5">
            {starting ? (
              <div className="flex flex-col items-center justify-center py-8 text-xs text-[var(--bm-text-muted)]">
                <Loader2 className="h-6 w-6 animate-spin text-[var(--bm-brand)]" />
                <span className="mt-2">正在启动局域网临时同步服务...</span>
              </div>
            ) : sendError ? (
              <div className="space-y-3 rounded-xl border border-[var(--bm-danger-border)] bg-[var(--bm-danger-soft)] p-3 text-xs text-[var(--bm-danger)]">
                <p>{sendError}</p>
                <Button size="sm" variant="soft" onClick={() => void startSession()}>
                  重试
                </Button>
              </div>
            ) : session ? (
              <>
                {/* 4-Digit Pairing Code */}
                <div className="rounded-2xl border border-[var(--bm-brand)]/25 bg-[var(--bm-brand-soft)]/50 p-3.5 text-center">
                  <p className="text-[11px] font-medium text-[var(--bm-text-secondary)]">
                    4 位局域网同步码（另一台设备输入即可自动发现并同步）
                  </p>
                  <div className="mt-1.5 font-mono text-3xl font-extrabold tracking-[0.35em] text-[var(--bm-brand)] pl-[0.35em]">
                    {session.code}
                  </div>
                </div>

                {/* QR Code */}
                <div className="flex flex-col items-center gap-2">
                  {qrDataUrl && (
                    <div className="rounded-2xl border border-[var(--bm-border)] bg-white p-2.5 shadow-sm">
                      <img
                        src={qrDataUrl}
                        alt="局域网同步二维码"
                        className="h-40 w-40 rounded-lg"
                      />
                    </div>
                  )}
                  <p className="text-[11px] text-[var(--bm-text-muted)] text-center">
                    也可使用手机相机扫码打开本机局域网同步页 · 5 分钟后或关闭弹窗自动失效
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-0.5">
                    <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bm-bg-subtle)] px-2.5 py-1 font-mono text-[11px] text-[var(--bm-text-secondary)]">
                      <Wifi className="h-3 w-3 text-[var(--bm-brand)]" />
                      {session.ip}:{session.port}
                    </span>
                    <Button
                      size="sm"
                      variant="soft"
                      icon={
                        copiedUrl ? (
                          <Check className="h-3.5 w-3.5" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )
                      }
                      onClick={async () => {
                        const ok = await copyToClipboard(session.syncUrl);
                        if (ok) {
                          setCopiedUrl(true);
                          window.setTimeout(() => setCopiedUrl(false), 2000);
                        }
                      }}
                    >
                      {copiedUrl ? '已复制链接' : '复制同步链接'}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={<RefreshCw className="h-3.5 w-3.5" />}
                      onClick={() => void startSession()}
                    >
                      换一个码
                    </Button>
                  </div>
                </div>
              </>
            ) : null}
          </div>
        ) : (
          <div className="space-y-3.5">
            <div className="space-y-2">
              <label className="text-xs font-medium text-[var(--bm-text-secondary)]">
                输入发送端显示的 4 位数字同步码
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={4}
                  value={codeInput}
                  onChange={(e) => setCodeInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !pulling) {
                      void handlePullByCode();
                    }
                  }}
                  placeholder="例如 4829"
                  className="h-11 flex-1 rounded-xl border border-[var(--bm-border)] bg-[var(--bm-bg-subtle)] px-4 text-center font-mono text-xl font-bold tracking-[0.35em] text-[var(--bm-text-primary)] placeholder:tracking-normal placeholder:text-sm placeholder:font-normal placeholder:text-[var(--bm-text-muted)] focus:border-[var(--bm-brand)] focus:outline-none"
                />
                <Button
                  disabled={pulling || (codeInput.length !== 4 && !urlInput.trim())}
                  onClick={() => void handlePullByCode()}
                >
                  {pulling ? (
                    <span className="inline-flex items-center gap-1.5">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      同步中
                    </span>
                  ) : (
                    '一键同步'
                  )}
                </Button>
              </div>
              <p className="text-[11px] text-[var(--bm-text-muted)]">
                只需两台设备连在同一 Wi-Fi 下，无需手动输入 IP 地址。
              </p>
            </div>

            <div>
              <button
                type="button"
                onClick={() => setShowAdvancedInput((v) => !v)}
                className="text-[11px] font-medium text-[var(--bm-brand)] hover:underline cursor-pointer"
              >
                {showAdvancedInput
                  ? '收起手动链接 / IP 兜底输入'
                  : '扫不出来或公司 Wi-Fi 拦截广播？粘贴扫码链接 / IP:端口'}
              </button>
              {showAdvancedInput && (
                <div className="mt-2 space-y-1.5">
                  <input
                    type="text"
                    value={urlInput}
                    onChange={(e) => setUrlInput(e.target.value)}
                    placeholder="粘贴 http://192.168.x.x:端口/sync?token=... 或输入 192.168.x.x:端口"
                    className="h-9 w-full rounded-xl border border-[var(--bm-border)] bg-[var(--bm-bg-subtle)] px-3 font-mono text-xs text-[var(--bm-text-primary)] placeholder:font-sans placeholder:text-[var(--bm-text-muted)] focus:border-[var(--bm-brand)] focus:outline-none"
                  />
                  <p className="text-[11px] text-[var(--bm-text-muted)]">
                    若只填 IP:端口，请同时在上方填入 4 位同步码；若粘贴完整扫码链接则无需填码。
                  </p>
                </div>
              )}
            </div>

            {receiveStatus && (
              <div
                className={`rounded-xl px-3 py-2 text-xs leading-relaxed ${
                  receiveStatus.type === 'success'
                    ? 'border border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                    : 'border border-[var(--bm-danger-border)] bg-[var(--bm-danger-soft)] text-[var(--bm-danger)]'
                }`}
              >
                {receiveStatus.message}
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
