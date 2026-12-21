import { useCallback, useEffect, useState } from 'react';
import { Check, Copy, RefreshCw, Trash2 } from 'lucide-react';
import type { AppVersionInfo, DiagnosticEntry } from '@bili-music/shared';
import { Button, Modal } from '@bili-music/ui';
import { copyToClipboard } from '../lib/clipboard';
import { biliApi } from '../lib/tauri';

interface DiagnosticsModalProps {
  open: boolean;
  onClose: () => void;
  versionInfo: AppVersionInfo | null;
  onLogsChanged?: (count: number) => void;
}

function formatLogTime(tsMs: number): string {
  const d = new Date(tsMs);
  if (Number.isNaN(d.getTime())) return String(tsMs);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function levelBadgeClass(level: string): string {
  switch (level.toUpperCase()) {
    case 'FATAL':
      return 'bg-red-500/15 text-red-500 border-red-500/30';
    case 'ERROR':
      return 'bg-rose-500/15 text-rose-500 border-rose-500/30';
    case 'WARN':
      return 'bg-amber-500/15 text-amber-600 border-amber-500/30';
    default:
      return 'bg-[var(--bm-bg-hover)] text-[var(--bm-text-secondary)] border-[var(--bm-border)]';
  }
}

export function DiagnosticsModal({
  open,
  onClose,
  versionInfo,
  onLogsChanged,
}: DiagnosticsModalProps) {
  const [entries, setEntries] = useState<DiagnosticEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedAll, setCopiedAll] = useState(false);
  const [clearing, setClearing] = useState(false);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const list = await biliApi.listDiagnosticLogs();
      setEntries(list);
      onLogsChanged?.(list.length);
    } catch {
      setEntries([]);
    } finally {
      setLoading(false);
    }
  }, [onLogsChanged]);

  useEffect(() => {
    if (open) {
      void loadLogs();
    }
  }, [open, loadLogs]);

  const handleCopyOne = async (entry: DiagnosticEntry) => {
    const webVer = versionInfo?.webVersion ?? entry.nativeVersion;
    const text = `[BiliMusic v${webVer} / native v${entry.nativeVersion} / ${entry.os}-${entry.arch}]\n[${formatLogTime(entry.timestamp)}] [${entry.level}] [${entry.source}]\n${entry.message}`;
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedId(entry.id);
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === entry.id ? null : prev));
      }, 2000);
    }
  };

  const handleCopyAll = async () => {
    try {
      const report = await biliApi.getDiagnosticReport();
      const ok = await copyToClipboard(report);
      if (ok) {
        setCopiedAll(true);
        window.setTimeout(() => setCopiedAll(false), 2000);
      }
    } catch {
      // ignore
    }
  };

  const handleClear = async () => {
    setClearing(true);
    try {
      await biliApi.clearDiagnosticLogs();
      setEntries([]);
      onLogsChanged?.(0);
    } catch {
      // ignore
    } finally {
      setClearing(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="开发者诊断日志">
      <div className="space-y-3">
        {/* Summary & Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--bm-border)] bg-[var(--bm-bg-surface)] px-3 py-2 text-[11px] text-[var(--bm-text-muted)]">
          <span>
            v{versionInfo?.webVersion ?? __APP_VERSION__} · {versionInfo?.platform ?? 'unknown'} · 共{' '}
            <strong className="text-[var(--bm-text-primary)]">{entries.length}</strong> 条（最多保留
            100 条）
          </span>
          <div className="flex items-center gap-1.5">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void loadLogs()}
              disabled={loading}
              className="h-7 px-2 text-[11px]"
            >
              <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
              刷新
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void handleCopyAll()}
              disabled={entries.length === 0}
              className="h-7 px-2.5 text-[11px]"
            >
              {copiedAll ? (
                <>
                  <Check className="h-3 w-3 text-emerald-500" />
                  已复制全部
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" />
                  复制全部
                </>
              )}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void handleClear()}
              disabled={entries.length === 0 || clearing}
              className="h-7 px-2 text-[11px] text-[var(--bm-danger)] hover:text-[var(--bm-danger)]"
            >
              <Trash2 className="h-3 w-3" />
              清空
            </Button>
          </div>
        </div>

        {/* Entries List */}
        {entries.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[var(--bm-border)] py-10 text-center text-xs text-[var(--bm-text-muted)]">
            {loading ? '正在读取本地诊断日志...' : '暂无崩溃或异常日志记录'}
          </div>
        ) : (
          <div className="max-h-[52vh] space-y-2 overflow-y-auto pr-1">
            {entries.map((entry) => {
              const isCopied = copiedId === entry.id;
              return (
                <div
                  key={entry.id}
                  className="rounded-xl border border-[var(--bm-border)] bg-[var(--bm-bg-surface)] p-3 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-bold uppercase ${levelBadgeClass(entry.level)}`}
                      >
                        {entry.level}
                      </span>
                      <span className="truncate rounded-md bg-[var(--bm-bg-hover)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--bm-text-secondary)]">
                        {entry.source}
                      </span>
                      <span className="text-[10px] tabular-nums text-[var(--bm-text-muted)]">
                        {formatLogTime(entry.timestamp)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCopyOne(entry)}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[var(--bm-border)] bg-[var(--bm-bg-elevated)] px-2 py-1 text-[11px] font-medium text-[var(--bm-text-secondary)] transition-colors hover:border-[var(--bm-brand)]/50 hover:text-[var(--bm-text-primary)] cursor-pointer"
                    >
                      {isCopied ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-500" />
                          <span className="text-emerald-500">已复制</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          <span>复制</span>
                        </>
                      )}
                    </button>
                  </div>
                  <pre className="max-h-36 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-[var(--bm-bg-elevated)] px-2.5 py-2 font-mono text-[11px] leading-relaxed text-[var(--bm-text-primary)]">
                    {entry.message}
                  </pre>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Modal>
  );
}
