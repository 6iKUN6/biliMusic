import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Loader2, Sparkles, Subtitles } from 'lucide-react';
import { formatLyricsAsLrc, type LyricsResponse } from '@bili-music/shared';
import { copyToClipboard } from '../lib/clipboard';
import { biliApi } from '../lib/tauri';

interface LyricsViewProps {
  bvid: string;
  cid: number;
  title: string;
  author: string;
  currentTime: number;
  onSeek: (time: number) => void;
}

export function LyricsView({
  bvid,
  cid,
  title,
  author,
  currentTime,
  onSeek,
}: LyricsViewProps) {
  const [data, setData] = useState<LyricsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [copiedLrc, setCopiedLrc] = useState(false);
  const activeLineRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setData(null);
    void biliApi
      .getLyrics(bvid, cid)
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch(() => {
        if (!cancelled) {
          setData({ lines: [], sourceLabel: '', isAi: false, requiresLogin: false });
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [bvid, cid]);

  const activeIndex = useMemo(() => {
    if (!data || data.lines.length === 0) return -1;
    let idx = -1;
    for (let i = 0; i < data.lines.length; i += 1) {
      if (currentTime >= data.lines[i].from - 0.15) {
        idx = i;
      } else {
        break;
      }
    }
    return idx;
  }, [data, currentTime]);

  useEffect(() => {
    if (activeIndex >= 0 && activeLineRef.current) {
      activeLineRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeIndex]);

  const handleCopyLrc = async () => {
    if (!data || data.lines.length === 0) return;
    const lrc = formatLyricsAsLrc(data.lines, title, author);
    const ok = await copyToClipboard(lrc);
    if (ok) {
      setCopiedLrc(true);
      window.setTimeout(() => setCopiedLrc(false), 2200);
    }
  };

  if (loading) {
    return (
      <div className="flex h-64 sm:h-72 w-full flex-col items-center justify-center gap-2.5 rounded-3xl border border-[var(--bm-border)] bg-[var(--bm-bg-elevated)]/70 backdrop-blur-md">
        <Loader2 className="h-5 w-5 animate-spin text-[var(--bm-brand)]" />
        <p className="text-xs text-[var(--bm-text-muted)]">正在获取 B站 CC / AI 字幕...</p>
      </div>
    );
  }

  if (!data || data.lines.length === 0) {
    return (
      <div className="flex h-64 sm:h-72 w-full flex-col items-center justify-center gap-2 rounded-3xl border border-[var(--bm-border)] bg-[var(--bm-bg-elevated)]/70 px-6 text-center backdrop-blur-md">
        <Subtitles className="h-7 w-7 text-[var(--bm-text-muted)] opacity-60" strokeWidth={1.7} />
        <p className="text-sm font-semibold text-[var(--bm-text-primary)]">
          {data?.requiresLogin ? '登录后可加载 B站 AI / CC 字幕' : '暂无可用字幕歌词'}
        </p>
        <p className="text-xs leading-relaxed text-[var(--bm-text-muted)]">
          {data?.requiresLogin
            ? 'B站字幕接口需要登录态，扫码登录后将自动把视频的 AI 字幕或 CC 字幕转为滚动歌词。'
            : '该视频未提供 CC 字幕或 AI 字幕，可点击右上角「词」切回黑胶唱片。'}
        </p>
      </div>
    );
  }

  return (
    <div className="flex h-64 sm:h-72 w-full flex-col overflow-hidden rounded-3xl border border-[var(--bm-border)] bg-[var(--bm-bg-elevated)]/75 backdrop-blur-md">
      {/* Header: subtitle source & copy LRC */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--bm-border)]/70 px-4 py-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--bm-text-secondary)]">
          {data.isAi ? (
            <Sparkles className="h-3.5 w-3.5 text-[var(--bm-brand)]" />
          ) : (
            <Subtitles className="h-3.5 w-3.5 text-[var(--bm-brand)]" />
          )}
          <span>{data.sourceLabel || (data.isAi ? 'B站 AI 字幕' : 'B站 CC 字幕')}</span>
        </span>
        <button
          type="button"
          onClick={() => void handleCopyLrc()}
          className="inline-flex items-center gap-1 rounded-full border border-[var(--bm-border)] bg-[var(--bm-bg-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--bm-text-secondary)] transition-colors hover:border-[var(--bm-brand)]/50 hover:text-[var(--bm-brand)] cursor-pointer"
        >
          {copiedLrc ? (
            <>
              <Check className="h-3 w-3 text-emerald-500" />
              <span className="text-emerald-500">已复制 LRC</span>
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" />
              <span>复制 LRC</span>
            </>
          )}
        </button>
      </div>

      {/* Synced scrollable lyric lines */}
      <div className="flex-1 overflow-y-auto px-4 py-6 space-y-3 text-center">
        {data.lines.map((line, idx) => {
          const isActive = idx === activeIndex;
          return (
            <button
              key={`${line.from}-${idx}`}
              ref={isActive ? activeLineRef : undefined}
              type="button"
              onClick={() => onSeek(line.from)}
              className={`block w-full rounded-lg px-2 py-1 text-center transition-all duration-200 cursor-pointer ${
                isActive
                  ? 'text-[15px] font-bold text-[var(--bm-brand)] scale-[1.02]'
                  : 'text-[13px] text-[var(--bm-text-muted)] hover:text-[var(--bm-text-primary)]'
              }`}
            >
              {line.content}
            </button>
          );
        })}
      </div>
    </div>
  );
}
