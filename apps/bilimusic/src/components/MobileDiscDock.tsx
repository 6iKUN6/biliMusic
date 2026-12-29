import { useRef, useState, type TouchEvent } from 'react';
import { Disc3, Play } from 'lucide-react';
import { usePlayerStore } from '../store/playerStore';

interface MobileDiscDockProps {
  onHint?: (msg: string) => void;
}

/**
 * Circular vinyl disc embedded in the center of the mobile floating TabBar.
 * - Tap: open fullscreen vinyl player (if a track is loaded)
 * - Swipe left / right: next / previous track
 * - Long press (450ms): toggle play / pause
 * - Outer SVG ring displays real-time playback progress
 */
export function MobileDiscDock({ onHint }: MobileDiscDockProps) {
  const {
    queue,
    currentIndex,
    isPlaying,
    isLoadingStream,
    playbackProgress,
    setPlayerExpanded,
    nextTrack,
    prevTrack,
    requestTogglePlay,
  } = usePlayerStore();

  const currentTrack = currentIndex >= 0 ? queue[currentIndex] : null;
  const [dragX, setDragX] = useState(0);
  const [dragging, setDragging] = useState(false);

  const touchStateRef = useRef<{
    startX: number;
    startY: number;
    swiped: boolean;
    longPressed: boolean;
    timer: number | null;
  } | null>(null);

  const clearLongPressTimer = () => {
    if (touchStateRef.current?.timer != null) {
      window.clearTimeout(touchStateRef.current.timer);
      touchStateRef.current.timer = null;
    }
  };

  const handleTouchStart = (e: TouchEvent<HTMLButtonElement>) => {
    const t = e.touches[0];
    if (!t) return;
    const timer = currentTrack
      ? window.setTimeout(() => {
          if (touchStateRef.current && !touchStateRef.current.swiped) {
            touchStateRef.current.longPressed = true;
            requestTogglePlay();
            onHint?.(isPlaying ? '已暂停' : '继续播放');
          }
        }, 450)
      : null;

    touchStateRef.current = {
      startX: t.clientX,
      startY: t.clientY,
      swiped: false,
      longPressed: false,
      timer,
    };
  };

  const handleTouchMove = (e: TouchEvent<HTMLButtonElement>) => {
    const st = touchStateRef.current;
    const t = e.touches[0];
    if (!st || !t) return;
    const dx = t.clientX - st.startX;
    const dy = t.clientY - st.startY;
    if (Math.abs(dx) > 10 || Math.abs(dy) > 10) {
      clearLongPressTimer();
    }
    if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) && currentTrack) {
      st.swiped = true;
      setDragging(true);
      setDragX(Math.max(-28, Math.min(28, dx * 0.45)));
    }
  };

  const handleTouchEnd = () => {
    const st = touchStateRef.current;
    clearLongPressTimer();
    touchStateRef.current = null;
    setDragging(false);

    if (st?.swiped && currentTrack) {
      const dist = dragX;
      setDragX(0);
      if (dist <= -14) {
        const nextIdx = currentIndex + 1 < queue.length ? currentIndex + 1 : 0;
        const nextTitle = queue[nextIdx]?.title;
        void nextTrack();
        onHint?.(nextTitle ? `下一首：${nextTitle}` : '下一首');
      } else if (dist >= 14) {
        const prevIdx = currentIndex <= 0 ? queue.length - 1 : currentIndex - 1;
        const prevTitle = queue[prevIdx]?.title;
        void prevTrack();
        onHint?.(prevTitle ? `上一首：${prevTitle}` : '上一首');
      }
      return;
    }

    setDragX(0);
    if (st?.longPressed) return;
  };

  const handleClick = () => {
    if (!currentTrack) {
      onHint?.('点击任意歌曲即可开始播放');
      return;
    }
    setPlayerExpanded(true);
  };

  // SVG progress ring geometry (60x60 viewBox, r=27)
  const radius = 27;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - (currentTrack ? playbackProgress : 0));

  return (
    <button
      type="button"
      onClick={handleClick}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
      aria-label={currentTrack ? `展开播放页：${currentTrack.title}` : '暂未播放曲目'}
      style={{
        transform: dragX !== 0 ? `translate3d(${dragX}px, 0, 0)` : undefined,
        transition: dragging ? 'none' : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
      }}
      className={`pointer-events-auto group relative flex h-[54px] w-[54px] shrink-0 items-center justify-center rounded-full border border-[var(--bm-glass-border)] bg-[var(--bm-bg-glass)] shadow-[var(--bm-shadow-float)] ring-1 ring-inset ring-white/25 dark:ring-white/10 backdrop-blur-2xl cursor-pointer active:scale-92 ${
        currentTrack && isPlaying ? 'bm-disc-glow' : ''
      }`}
    >
      {/* Outer SVG Progress Ring */}
      <svg
        viewBox="0 0 60 60"
        className="pointer-events-none absolute inset-0 h-full w-full -rotate-90"
      >
        <circle
          cx="30"
          cy="30"
          r={radius}
          fill="none"
          stroke="var(--bm-border)"
          strokeWidth="2.4"
          opacity="0.65"
        />
        {currentTrack && (
          <circle
            cx="30"
            cy="30"
            r={radius}
            fill="none"
            stroke="var(--bm-brand)"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            style={{ transition: 'stroke-dashoffset 200ms linear' }}
          />
        )}
      </svg>

      {/* Inner Vinyl Disc */}
      <div
        className={`relative h-[42px] w-[42px] overflow-hidden rounded-full bg-[#18191c] ring-2 ring-[#26282d] ${
          currentTrack && isPlaying ? 'bm-vinyl-spin' : ''
        }`}
      >
        {currentTrack?.cover ? (
          <img
            src={currentTrack.cover}
            alt={currentTrack.title}
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-[var(--bm-brand-soft)] text-[var(--bm-brand)]">
            <Disc3 className="h-5 w-5" strokeWidth={2} />
          </div>
        )}

        {/* Vinyl center hole / subtle pause play indicator */}
        {currentTrack && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            {isLoadingStream ? (
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
            ) : !isPlaying ? (
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-xs">
                <Play className="h-2.5 w-2.5 fill-current translate-x-[0.5px]" />
              </span>
            ) : (
              <span className="h-2.5 w-2.5 rounded-full border border-white/60 bg-[#18191c]" />
            )}
          </div>
        )}
      </div>
    </button>
  );
}
