import { useEffect, useLayoutEffect, useRef, useState, type TouchEvent } from 'react';
import { listen } from '@tauri-apps/api/event';
import {
  ChevronDown,
  ChevronLeft,
  Disc3,
  ExternalLink,
  Gauge,
  Image as ImageIcon,
  ListMusic,
  Maximize2,
  MoreHorizontal,
  Pause,
  PictureInPicture2,
  Pin,
  PinOff,
  Play,
  RefreshCw,
  Repeat,
  Repeat1,
  Scissors,
  Shuffle,
  SkipBack,
  SkipForward,
  Sparkles,
  Star,
  Timer,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { formatDuration } from '@bili-music/shared';
import {
  Badge,
  Button,
  CoverArt,
  IconButton,
  Modal,
  Sheet,
  Slider,
  Tooltip,
  VinylDisc,
} from '@bili-music/ui';
import { biliApi } from '../lib/tauri';
import {
  registerAndroidMediaActionHandler,
  syncAndroidMediaNotification,
  type NativeMediaAction,
} from '../lib/nativeMedia';
import { usePlayerStore } from '../store/playerStore';
import { DanmakuOverlay } from './DanmakuOverlay';
import { LyricsView } from './LyricsView';

function compactQualityLabel(label: string): string {
  const trimmed = label.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('Hi-Res')) return 'Hi-Res';
  if (trimmed.startsWith('杜比')) return '杜比';
  const match = trimmed.match(/^(\d+K)/i);
  if (match) return match[1].toUpperCase();
  return trimmed.split(/\s+/)[0] || trimmed;
}

function categoryLabel(category: string): string {
  switch (category) {
    case 'intro':
      return '片头';
    case 'outro':
      return '片尾';
    case 'music_offtopic':
      return '非音乐片段';
    case 'sponsor':
      return '恰饭广告';
    default:
      return '闲聊片段';
  }
}

interface PlayerBarProps {
  miniMode?: boolean;
  onToggleMiniMode?: () => void;
  onOpenArtist?: (mid: number, name: string) => void;
}

export function PlayerBar({
  miniMode = false,
  onToggleMiniMode,
  onOpenArtist,
}: PlayerBarProps) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const skippedRef = useRef<Set<string>>(new Set());
  const autoRetriedTrackRef = useRef<string | null>(null);
  const pendingResumeTimeRef = useRef<number | null>(null);
  const [miniPinned, setMiniPinned] = useState(true);

  const {
    queue,
    currentIndex,
    isPlaying,
    isLoadingStream,
    streamUrl,
    qualityLabel,
    playMode,
    volume,
    playbackRate,
    sleepTimer,
    togglePlayNonce,
    queueSheetOpen,
    playerExpanded: expanded,
    autoSkipIntroOutro,
    skipSegments,
    currentTrim,
    relatedTracks,
    loadingRelated,
    favoriteArtists,
    error,
    setQueueSheetOpen,
    setPlayerExpanded: setExpanded,
    setIsPlaying,
    togglePlayMode,
    toggleFavoriteArtist,
    setVolume,
    setPlaybackRate,
    setSleepTimerMinutes,
    setSleepTimerAfterTrack,
    clearSleepTimer,
    persistPlaybackPosition,
    consumeSavedPosition,
    setPlaybackProgress,
    setCurrentTrackTrim,
    clearCurrentTrackTrim,
    refreshRelatedForCurrent,
    addTracks,
    playTrackAt,
    nextTrack,
    prevTrack,
    retryCurrentTrack,
    setError,
    clearError,
  } = usePlayerStore();

  const currentTrack = currentIndex >= 0 ? queue[currentIndex] : null;
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [seekingTime, setSeekingTime] = useState<number | null>(null);
  const [muted, setMuted] = useState(false);
  const [volumePopoverOpen, setVolumePopoverOpen] = useState(false);
  const volumePopoverRef = useRef<HTMLDivElement>(null);
  const [skipNotice, setSkipNotice] = useState<string | null>(null);
  const [swipeX, setSwipeX] = useState(0);
  const [swipingDismissX, setSwipingDismissX] = useState(false);
  const [playerMounted, setPlayerMounted] = useState(false);
  const [playerClosing, setPlayerClosing] = useState(false);
  const [relatedSheetOpen, setRelatedSheetOpen] = useState(false);
  const [deferredCover, setDeferredCover] = useState<string>('');
  const [sleepRemainingSec, setSleepRemainingSec] = useState<number | null>(null);
  const lastPersistTimeRef = useRef<number>(0);
  const lastProgressSyncRef = useRef<number>(0);
  const snapTimerRef = useRef<number | null>(null);
  const fallbackResetTimerRef = useRef<number | null>(null);
  const expandedBodyRef = useRef<HTMLDivElement>(null);
  const trackRailRef = useRef<HTMLDivElement>(null);
  const swipeYRef = useRef<number>(0);
  const snapLockedRef = useRef<boolean>(false);
  const awaitingTrackSwapRef = useRef<boolean>(false);
  const lastGestureEndTimeRef = useRef<number>(0);
  const swipeTargetsRef = useRef<{
    prevIndex: number | null;
    nextIndex: number | null;
    nextRecommended: (typeof queue)[number] | null;
  }>({ prevIndex: null, nextIndex: null, nextRecommended: null });
  const swipeTouchRef = useRef<{
    startX: number;
    startY: number;
    startTime: number;
    canEdgeSwipe: boolean;
    canTrackSwipeY: boolean;
    axis: 'none' | 'y' | 'x' | 'other';
  } | null>(null);

  const resetRailImmediate = () => {
    const rail = trackRailRef.current;
    if (rail) {
      rail.style.transition = 'none';
      rail.style.transform = 'translate3d(0, 0, 0)';
    }
    swipeYRef.current = 0;
    snapLockedRef.current = false;
    awaitingTrackSwapRef.current = false;
  };

  // Atomically reset rail to 0px BEFORE paint on the exact frame the new track commits -> zero snap bounce!
  useLayoutEffect(() => {
    if (awaitingTrackSwapRef.current) {
      if (fallbackResetTimerRef.current !== null) {
        window.clearTimeout(fallbackResetTimerRef.current);
        fallbackResetTimerRef.current = null;
      }
      resetRailImmediate();
    }
  }, [currentTrack?.id]);

  // Defer ambient blurred backdrop cover updates slightly so track-swap frames stay 60fps
  useEffect(() => {
    const nextCover = currentTrack?.cover || '';
    if (!nextCover) {
      setDeferredCover('');
      return;
    }
    const id = window.setTimeout(() => {
      setDeferredCover(nextCover);
    }, 120);
    return () => window.clearTimeout(id);
  }, [currentTrack?.cover]);

  useEffect(() => {
    return () => {
      if (snapTimerRef.current !== null) window.clearTimeout(snapTimerRef.current);
      if (fallbackResetTimerRef.current !== null) window.clearTimeout(fallbackResetTimerRef.current);
    };
  }, []);

  const handlePlayerTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    if (snapLockedRef.current) return;
    const t = e.touches[0];
    if (!t) return;
    // Ignore touch starting directly on range slider thumb/track so seeking never conflicts
    const target = e.target as HTMLElement | null;
    if (target?.closest('[role="slider"]')) {
      swipeTouchRef.current = null;
      return;
    }
    const canEdgeSwipe = t.clientX <= 52;
    const canTrackSwipeY = !showLyrics && (queue.length > 1 || relatedTracks.length > 0);
    if (!canEdgeSwipe && !canTrackSwipeY) {
      swipeTouchRef.current = null;
      return;
    }
    swipeTouchRef.current = {
      startX: t.clientX,
      startY: t.clientY,
      startTime: performance.now(),
      canEdgeSwipe,
      canTrackSwipeY,
      axis: 'none',
    };
  };

  const handlePlayerTouchMove = (e: TouchEvent<HTMLDivElement>) => {
    const st = swipeTouchRef.current;
    const t = e.touches[0];
    if (!st || !t) return;
    const dx = t.clientX - st.startX;
    const dy = t.clientY - st.startY;
    if (st.axis === 'none') {
      if (st.canEdgeSwipe && dx > 12 && dx > Math.abs(dy) * 1.2) {
        st.axis = 'x';
        setSwipingDismissX(true);
      } else if (st.canTrackSwipeY && Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx) * 1.15) {
        st.axis = 'y';
        if (trackRailRef.current) {
          trackRailRef.current.style.transition = 'none';
        }
      } else if (Math.abs(dx) > 14 || Math.abs(dy) > 14) {
        st.axis = 'other';
        return;
      } else {
        return;
      }
    }
    if (st.axis === 'x') {
      setSwipeX(Math.max(0, dx));
    } else if (st.axis === 'y') {
      // Zero-rerender direct GPU transform for buttery 60/120fps tracking
      const vh = expandedBodyRef.current?.clientHeight || window.innerHeight * 0.85;
      const clamped = Math.max(-vh, Math.min(vh, dy));
      swipeYRef.current = clamped;
      if (trackRailRef.current) {
        trackRailRef.current.style.transform = `translate3d(0, ${clamped}px, 0)`;
      }
    }
  };

  const handlePlayerTouchEnd = () => {
    const st = swipeTouchRef.current;
    swipeTouchRef.current = null;
    if (!st) {
      setSwipingDismissX(false);
      setSwipeX(0);
      return;
    }
    const elapsed = Math.max(1, performance.now() - st.startTime);

    if (st.axis === 'x') {
      lastGestureEndTimeRef.current = performance.now();
      const dist = swipeX;
      const velocity = dist / elapsed;
      setSwipingDismissX(false);
      setSwipeX(0);
      if (dist > 80 || velocity > 0.45) {
        setExpanded(false);
      }
      return;
    }

    if (st.axis === 'y') {
      lastGestureEndTimeRef.current = performance.now();
      const dist = swipeYRef.current;
      const velocity = Math.abs(dist) / elapsed;
      const vh = expandedBodyRef.current?.clientHeight || window.innerHeight * 0.85;
      const threshold = Math.min(120, vh * 0.16);
      const rail = trackRailRef.current;

      const triggerSnap = (targetY: number, direction: 'next' | 'prev' | 'cancel') => {
        snapLockedRef.current = true;
        swipeYRef.current = targetY;

        let finished = false;
        const finishSnap = () => {
          if (finished) return;
          finished = true;
          if (snapTimerRef.current !== null) {
            window.clearTimeout(snapTimerRef.current);
            snapTimerRef.current = null;
          }
          if (rail) {
            rail.removeEventListener('transitionend', onTransitionEnd);
          }

          if (direction === 'cancel') {
            resetRailImmediate();
            return;
          }

          awaitingTrackSwapRef.current = true;
          const targets = swipeTargetsRef.current;
          if (direction === 'next') {
            if (targets.nextIndex !== null) {
              void playTrackAt(targets.nextIndex);
            } else if (targets.nextRecommended) {
              void addTracks([targets.nextRecommended], true);
            } else {
              void nextTrack();
            }
          } else if (targets.prevIndex !== null) {
            void playTrackAt(targets.prevIndex);
          } else {
            void prevTrack();
          }

          // Safety fallback in case track id does not change
          if (fallbackResetTimerRef.current !== null) {
            window.clearTimeout(fallbackResetTimerRef.current);
          }
          fallbackResetTimerRef.current = window.setTimeout(() => {
            fallbackResetTimerRef.current = null;
            if (awaitingTrackSwapRef.current) {
              resetRailImmediate();
            }
          }, 360);
        };

        const onTransitionEnd = (ev: TransitionEvent) => {
          if (ev.target === rail && ev.propertyName === 'transform') {
            finishSnap();
          }
        };

        if (rail) {
          rail.addEventListener('transitionend', onTransitionEnd);
          rail.style.transition = 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1)';
          rail.style.transform = `translate3d(0, ${targetY}px, 0)`;
        }
        if (snapTimerRef.current !== null) window.clearTimeout(snapTimerRef.current);
        snapTimerRef.current = window.setTimeout(finishSnap, 280);
      };

      const targets = swipeTargetsRef.current;
      const hasNext = targets.nextIndex !== null || targets.nextRecommended !== null;
      const hasPrev = targets.prevIndex !== null;

      if (hasNext && (dist <= -threshold || (dist < -28 && velocity > 0.35))) {
        triggerSnap(-vh, 'next');
        return;
      }

      if (hasPrev && (dist >= threshold || (dist > 28 && velocity > 0.35))) {
        triggerSnap(vh, 'prev');
        return;
      }

      triggerSnap(0, 'cancel');
      return;
    }

    setSwipingDismissX(false);
    setSwipeX(0);
  };
  const [artStyle, setArtStyle] = useState<'vinyl' | 'cover'>(() => {
    try {
      return window.localStorage.getItem('bilimusic_art_style') === 'cover' ? 'cover' : 'vinyl';
    } catch {
      return 'vinyl';
    }
  });
  const [danmakuEnabled, setDanmakuEnabled] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('bilimusic_danmaku') !== 'false';
    } catch {
      return true;
    }
  });
  const [showLyrics, setShowLyrics] = useState(false);
  const [trimPanelOpen, setTrimPanelOpen] = useState(false);

  const toggleDanmaku = () => {
    setDanmakuEnabled((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('bilimusic_danmaku', next ? 'true' : 'false');
      } catch {
        // ignore
      }
      return next;
    });
  };

  const toggleArtStyle = () => {
    setArtStyle((prev) => {
      const next = prev === 'vinyl' ? 'cover' : 'vinyl';
      try {
        window.localStorage.setItem('bilimusic_art_style', next);
      } catch {
        // ignore
      }
      return next;
    });
  };

  // Reset per-track auto-retry state when switching tracks
  useEffect(() => {
    autoRetriedTrackRef.current = null;
    pendingResumeTimeRef.current = null;
  }, [currentTrack?.id]);

  // Sync audio source
  useEffect(() => {
    const audio = audioRef.current;
    skippedRef.current.clear();
    setSkipNotice(null);

    if (!audio) return;
    if (!streamUrl) {
      audio.removeAttribute('src');
      audio.load();
      setCurrentTime(0);
      setDuration(0);
      return;
    }

    audio.src = streamUrl;
    audio.load();
    audio
      .play()
      .then(() => setIsPlaying(true))
      .catch((err: unknown) => {
        setIsPlaying(false);
        const name = err instanceof Error ? err.name : '';
        if (name === 'AbortError') return;
        const msg = err instanceof Error ? err.message : String(err);
        setError(`音频播放启动失败：${msg || '请重试或切换其他曲目'}`);
      });
  }, [streamUrl, setIsPlaying, setError]);

  // Auto-hide skip toast after 2.6s
  useEffect(() => {
    if (!skipNotice) return;
    const t = window.setTimeout(() => setSkipNotice(null), 2600);
    return () => window.clearTimeout(t);
  }, [skipNotice]);

  // Sync volume
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = muted ? 0 : volume;
    }
  }, [volume, muted]);

  // Sync OS Media Session API
  useEffect(() => {
    if (!('mediaSession' in navigator) || !currentTrack) return;

    navigator.mediaSession.metadata = new MediaMetadata({
      title: currentTrack.title,
      artist: currentTrack.author,
      album: 'BiliMusic',
      artwork: currentTrack.cover
        ? [{ src: currentTrack.cover, sizes: '512x512', type: 'image/jpeg' }]
        : [],
    });

    navigator.mediaSession.setActionHandler('play', () => {
      void audioRef.current?.play().catch(() => {});
    });
    navigator.mediaSession.setActionHandler('pause', () => {
      audioRef.current?.pause();
    });
    navigator.mediaSession.setActionHandler('previoustrack', () => {
      void prevTrack();
    });
    navigator.mediaSession.setActionHandler('nexttrack', () => {
      void nextTrack();
    });
  }, [currentTrack, nextTrack, prevTrack]);

  // Smooth mount / unmount lifecycle for fullscreen player slide animation
  useEffect(() => {
    if (expanded && currentTrack) {
      setPlayerClosing(false);
      setPlayerMounted(true);
      return;
    }
    if (playerMounted) {
      setPlayerClosing(true);
      const timer = window.setTimeout(() => {
        setPlayerMounted(false);
        setPlayerClosing(false);
      }, 230);
      return () => window.clearTimeout(timer);
    }
  }, [expanded, currentTrack, playerMounted]);

  // Close volume popover & related sheet when collapsing fullscreen player
  useEffect(() => {
    if (!expanded) {
      setVolumePopoverOpen(false);
      setRelatedSheetOpen(false);
      return;
    }
    if (!volumePopoverOpen) return;
    const handleOutside = (e: PointerEvent) => {
      if (volumePopoverRef.current && !volumePopoverRef.current.contains(e.target as Node)) {
        setVolumePopoverOpen(false);
      }
    };
    window.addEventListener('pointerdown', handleOutside);
    return () => window.removeEventListener('pointerdown', handleOutside);
  }, [expanded, volumePopoverOpen]);

  // Respond to external play/pause toggle requests (e.g. long-pressing center mobile disc)
  useEffect(() => {
    if (togglePlayNonce > 0) {
      handleTogglePlayRef.current();
    }
  }, [togglePlayNonce]);

  // Desktop keyboard shortcuts (Space: play/pause, Alt+Left/Right: prev/next)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.code === 'Space' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (queue.length > 0) {
          e.preventDefault();
          handleTogglePlayRef.current();
        }
      } else if (e.altKey && e.key === 'ArrowLeft') {
        if (queue.length > 0) {
          e.preventDefault();
          void prevTrack();
        }
      } else if (e.altKey && e.key === 'ArrowRight') {
        if (queue.length > 0) {
          e.preventDefault();
          void nextTrack();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [queue.length, prevTrack, nextTrack]);

  // Sync playback rate to HTMLAudioElement
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate, streamUrl]);

  // Sleep timer countdown
  useEffect(() => {
    if (!sleepTimer || sleepTimer.mode !== 'duration') {
      setSleepRemainingSec(null);
      return;
    }
    const tick = () => {
      const remain = Math.max(0, Math.ceil((sleepTimer.endAt - Date.now()) / 1000));
      setSleepRemainingSec(remain);
      if (remain <= 0) {
        audioRef.current?.pause();
        setIsPlaying(false);
        clearSleepTimer();
        setSkipNotice('睡眠定时已到，已暂停播放');
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [sleepTimer, clearSleepTimer, setIsPlaying]);

  const handleArtworkClick = () => {
    // Prevent synthetic click fired right after a swipe-to-dismiss or vertical track-swipe gesture
    if (performance.now() - lastGestureEndTimeRef.current < 450) {
      return;
    }
    handleTogglePlay();
  };

  const handleTogglePlay = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (!streamUrl) {
      if (currentIndex >= 0 && currentTrack) {
        void playTrackAt(currentIndex);
      }
      return;
    }
    if (audio.paused) {
      void audio.play().catch((err: unknown) => {
        setIsPlaying(false);
        const msg = err instanceof Error ? err.message : String(err);
        void biliApi
          .appendDiagnosticLog('ERROR', 'audio-toggle-play', `${msg} | url=${streamUrl}`)
          .catch(() => {});
        setError(`音频播放失败：${msg || '请重试或切换其他曲目'}`);
      });
    } else {
      audio.pause();
    }
  };

  const handleTogglePlayRef = useRef<() => void>(() => {});
  handleTogglePlayRef.current = handleTogglePlay;

  // Sync playback status to desktop tray menu & Android foreground notification
  useEffect(() => {
    const title = currentTrack?.title ?? null;
    const author = currentTrack?.author ?? null;
    const cover = currentTrack?.cover ?? null;
    const pos = audioRef.current?.currentTime ?? currentTime;
    const dur = duration || currentTrack?.duration || 0;
    void biliApi.syncTrayPlaybackState(title, author, isPlaying).catch(() => {});
    syncAndroidMediaNotification({
      title,
      author,
      cover,
      isPlaying,
      positionSec: pos,
      durationSec: dur,
    });
    // Intentionally sync on track/play/duration changes (Android MediaSession advances the progress bar automatically at 1x speed)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentTrack?.id, currentTrack?.title, currentTrack?.author, currentTrack?.cover, isPlaying, duration]);

  // Listen to desktop tray menu & Android notification media actions (including notification seekbar)
  useEffect(() => {
    const dispatchAction = (action: NativeMediaAction) => {
      if (action === 'toggle') {
        handleTogglePlayRef.current();
      } else if (action === 'prev') {
        void prevTrack();
      } else if (action === 'next') {
        void nextTrack();
      }
    };

    const handleNativeSeek = (positionSec: number) => {
      if (audioRef.current && Number.isFinite(positionSec)) {
        audioRef.current.currentTime = Math.max(0, positionSec);
        setCurrentTime(Math.max(0, positionSec));
      }
    };

    const unregisterAndroid = registerAndroidMediaActionHandler(dispatchAction, handleNativeSeek);

    let unlistenTray: (() => void) | undefined;
    void listen<NativeMediaAction>('tray-media-action', (event) => {
      dispatchAction(event.payload);
    })
      .then((fn) => {
        unlistenTray = fn;
      })
      .catch(() => {});

    return () => {
      unregisterAndroid();
      unlistenTray?.();
    };
  }, [prevTrack, nextTrack]);

  const handleToggleMiniPin = async () => {
    const next = !miniPinned;
    setMiniPinned(next);
    try {
      await biliApi.setMiniAlwaysOnTop(next);
    } catch {
      // ignore
    }
  };

  const handleEnded = () => {
    if (sleepTimer?.mode === 'after_track') {
      audioRef.current?.pause();
      setIsPlaying(false);
      clearSleepTimer();
      setSkipNotice('本首已播完，睡眠定时已暂停');
      return;
    }
    const audio = audioRef.current;
    if (playMode === 'single' && audio) {
      skippedRef.current.clear();
      audio.currentTime = 0;
      void audio.play().catch(() => {});
      return;
    }
    void nextTrack();
  };

  const handleTimeUpdate = (time: number) => {
    setCurrentTime(time);

    const nowMs = Date.now();
    if (nowMs - lastProgressSyncRef.current >= 350) {
      lastProgressSyncRef.current = nowMs;
      const totalDur = audioRef.current?.duration || currentTrack?.duration || 0;
      setPlaybackProgress(totalDur > 0 ? time / totalDur : 0);
    }
    if (nowMs - lastPersistTimeRef.current >= 5000 && time > 1) {
      lastPersistTimeRef.current = nowMs;
      persistPlaybackPosition(time);
    }

    if (!autoSkipIntroOutro || !audioRef.current) return;
    const total = audioRef.current.duration || currentTrack?.duration || 0;

    // 1. Prioritize user's custom local trim points for this track
    if (currentTrim) {
      if (
        currentTrim.startSec !== null &&
        currentTrim.startSec > 0.5 &&
        time < currentTrim.startSec - 0.3 &&
        !skippedRef.current.has('trim_start')
      ) {
        skippedRef.current.add('trim_start');
        setSkipNotice(`已跳至自定义起点 ${formatDuration(currentTrim.startSec)}`);
        audioRef.current.currentTime = currentTrim.startSec;
        setCurrentTime(currentTrim.startSec);
        return;
      }

      if (
        currentTrim.endSec !== null &&
        currentTrim.endSec > 1 &&
        time >= currentTrim.endSec &&
        !skippedRef.current.has('trim_end')
      ) {
        skippedRef.current.add('trim_end');
        setSkipNotice(`已达自定义终点 ${formatDuration(currentTrim.endSec)}`);
        handleEnded();
        return;
      }
    }

    // 2. Official Bilibili chapter viewpoints (intro / outro)
    if (skipSegments.length === 0) return;
    for (const seg of skipSegments) {
      const key = `${seg.start.toFixed(1)}_${seg.end.toFixed(1)}`;
      if (skippedRef.current.has(key)) continue;

      if (time >= seg.start && time < seg.end - 0.5) {
        skippedRef.current.add(key);
        const label = categoryLabel(seg.category);
        setSkipNotice(`已跳过官方分段${label}`);

        if (total > 0 && seg.end >= total - 2.5) {
          handleEnded();
        } else {
          audioRef.current.currentTime = seg.end;
          setCurrentTime(seg.end);
        }
        break;
      }
    }
  };

  const handleAudioError = () => {
    const mediaErr = audioRef.current?.error;
    setIsPlaying(false);
    if (!streamUrl) return;
    const reason =
      mediaErr?.code === 2
        ? '音频流网络加载失败（CDN 节点异常或已过期）'
        : mediaErr?.code === 3
          ? '音频解码失败（可能为不兼容的编码格式）'
          : mediaErr?.code === 4
            ? '音频流不可用或该视频暂不支持游客播放'
            : '音频加载出错';
    void biliApi
      .appendDiagnosticLog(
        'ERROR',
        'audio-element',
        `code=${mediaErr?.code ?? 0} msg=${mediaErr?.message ?? ''} pos=${Math.floor(currentTime)}/${Math.floor(effectiveDuration)} url=${streamUrl}`
      )
      .catch(() => {});

    // 1. If a network read error hits right near the end of the track, advance seamlessly
    if (
      mediaErr?.code === 2 &&
      effectiveDuration > 10 &&
      currentTime >= effectiveDuration - 5
    ) {
      handleEnded();
      return;
    }

    // 2. For mid-track network hiccups (e.g. Wi-Fi/5G switch), auto-resume once from currentTime
    if (
      mediaErr?.code === 2 &&
      currentTrack &&
      autoRetriedTrackRef.current !== currentTrack.id
    ) {
      autoRetriedTrackRef.current = currentTrack.id;
      pendingResumeTimeRef.current = currentTime > 2 ? currentTime : null;
      void retryCurrentTrack();
      return;
    }

    setError(`${currentTrack ? `《${currentTrack.title}》` : ''}${reason}`);
  };

  const displayTime = seekingTime ?? currentTime;
  const effectiveDuration = duration || currentTrack?.duration || 0;
  const progressPercent =
    effectiveDuration > 0 ? Math.min(100, (displayTime / effectiveDuration) * 100) : 0;

  const recommended = relatedTracks.slice(0, 6);
  const prevTargetIndex =
    queue.length > 1 ? (currentIndex <= 0 ? queue.length - 1 : currentIndex - 1) : null;
  const nextTargetIndex =
    currentIndex + 1 < queue.length
      ? currentIndex + 1
      : recommended.length === 0 && queue.length > 1
        ? 0
        : null;
  const nextRecommendedTarget = nextTargetIndex === null ? recommended[0] ?? null : null;

  swipeTargetsRef.current = {
    prevIndex: prevTargetIndex,
    nextIndex: nextTargetIndex,
    nextRecommended: nextRecommendedTarget,
  };

  const prevPreviewTrack = prevTargetIndex !== null ? queue[prevTargetIndex] : null;
  const nextPreviewTrack =
    nextTargetIndex !== null ? queue[nextTargetIndex] : nextRecommendedTarget;

  const audioElement = (
    <audio
      ref={audioRef}
      onPlay={() => setIsPlaying(true)}
      onPause={() => setIsPlaying(false)}
      onTimeUpdate={(e) => handleTimeUpdate(e.currentTarget.currentTime)}
      onLoadedMetadata={(e) => {
        const dur = e.currentTarget.duration;
        setDuration(dur);
        e.currentTarget.playbackRate = playbackRate;
        const savedPos = pendingResumeTimeRef.current ?? consumeSavedPosition();
        if (savedPos !== null && Number.isFinite(dur) && dur > 0) {
          const resumeAt = Math.min(savedPos, Math.max(0, dur - 1));
          pendingResumeTimeRef.current = null;
          e.currentTarget.currentTime = resumeAt;
          setCurrentTime(resumeAt);
        }
      }}
      onError={handleAudioError}
      onEnded={handleEnded}
    />
  );

  if (miniMode) {
    return (
      <>
        {audioElement}
        <div
          data-tauri-drag-region
          className="relative flex h-screen w-screen select-none items-center gap-3 overflow-hidden bg-[var(--bm-bg-elevated)] px-3.5 py-2.5 text-[var(--bm-text-primary)]"
        >
          {/* Spinning compact cover */}
          <div
            data-tauri-drag-region
            className="relative h-12 w-12 shrink-0 overflow-hidden rounded-full border-2 border-[var(--bm-border)] shadow-sm"
          >
            {currentTrack?.cover ? (
              <img
                src={currentTrack.cover}
                alt={currentTrack.title}
                referrerPolicy="no-referrer"
                className={`h-full w-full object-cover ${isPlaying ? 'bm-vinyl-spin' : ''}`}
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-[var(--bm-brand-soft)] text-[var(--bm-brand)]">
                <Disc3 className="h-5 w-5" />
              </div>
            )}
          </div>

          {/* Draggable track info */}
          <div data-tauri-drag-region className="min-w-0 flex-1 cursor-grab active:cursor-grabbing">
            <p
              data-tauri-drag-region
              className="truncate text-[13px] font-semibold leading-tight text-[var(--bm-text-primary)]"
            >
              {currentTrack ? currentTrack.title : 'BiliMusic 迷你模式'}
            </p>
            <p
              data-tauri-drag-region
              className="mt-0.5 truncate text-[11px] text-[var(--bm-text-muted)]"
            >
              {currentTrack
                ? `${currentTrack.author} · ${formatDuration(displayTime)} / ${formatDuration(effectiveDuration)}`
                : '拖住此处可自由移动'}
            </p>
          </div>

          {/* Playback controls */}
          <div className="flex shrink-0 items-center gap-0.5">
            <IconButton
              size="sm"
              onClick={() => void prevTrack()}
              disabled={queue.length === 0}
              aria-label="上一曲"
            >
              <SkipBack className="h-3.5 w-3.5 fill-current" strokeWidth={1.8} />
            </IconButton>

            <button
              type="button"
              onClick={handleTogglePlay}
              disabled={!currentTrack || isLoadingStream}
              aria-label={isPlaying ? '暂停' : '播放'}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[var(--bm-brand)] text-white shadow-[var(--bm-shadow-brand)] transition-transform hover:scale-105 active:scale-95 disabled:opacity-40 cursor-pointer"
            >
              {isLoadingStream ? (
                <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white border-t-transparent" />
              ) : isPlaying ? (
                <Pause className="h-3.5 w-3.5 fill-current" />
              ) : (
                <Play className="h-3.5 w-3.5 translate-x-[0.5px] fill-current" />
              )}
            </button>

            <IconButton
              size="sm"
              onClick={() => void nextTrack()}
              disabled={queue.length === 0}
              aria-label="下一曲"
            >
              <SkipForward className="h-3.5 w-3.5 fill-current" strokeWidth={1.8} />
            </IconButton>
          </div>

          {/* Pin & Expand actions */}
          <div className="flex shrink-0 items-center gap-0.5 border-l border-[var(--bm-border)] pl-1.5">
            <IconButton
              size="sm"
              active={miniPinned}
              onClick={() => void handleToggleMiniPin()}
              aria-label={miniPinned ? '取消置顶' : '窗口置顶'}
              title={miniPinned ? '已置顶（点击取消）' : '窗口置顶'}
            >
              {miniPinned ? <Pin className="h-3.5 w-3.5" /> : <PinOff className="h-3.5 w-3.5" />}
            </IconButton>

            <IconButton
              size="sm"
              onClick={onToggleMiniMode}
              aria-label="恢复主窗口"
              title="恢复主窗口"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </IconButton>
          </div>

          {/* Subtle clickable progress bar pinned to bottom edge */}
          <div
            className="absolute inset-x-0 bottom-0 h-1 cursor-pointer bg-[var(--bm-bg-subtle)]"
            onClick={(e) => {
              if (!audioRef.current || effectiveDuration <= 0) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
              const nextTime = ratio * effectiveDuration;
              audioRef.current.currentTime = nextTime;
              setCurrentTime(nextTime);
            }}
          >
            <div
              className="h-full bg-[var(--bm-brand)] transition-[width] duration-150"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      {audioElement}

      {/* Floating Playback Error Toast (always visible above player bar) */}
      {error && (
        <div className="fixed bottom-24 left-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2">
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--bm-danger-border)] bg-[var(--bm-bg-elevated)] px-4 py-2.5 text-xs text-[var(--bm-danger)] shadow-[var(--bm-shadow-md)]">
            <span className="min-w-0 flex-1 truncate">{error}</span>
            <div className="flex items-center gap-2 shrink-0">
              {currentTrack && (
                <button
                  type="button"
                  onClick={() => void retryCurrentTrack()}
                  className="font-semibold text-[var(--bm-brand)] hover:underline cursor-pointer"
                >
                  重试
                </button>
              )}
              <button
                type="button"
                onClick={clearError}
                className="text-[var(--bm-text-muted)] hover:text-[var(--bm-text-primary)] cursor-pointer"
              >
                关闭
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Skip Toast Notification */}
      {skipNotice && (
        <div className="pointer-events-none fixed bottom-24 left-1/2 z-50 -translate-x-1/2">
          <div className="flex items-center gap-1.5 rounded-full bg-[var(--bm-brand)] px-3.5 py-1.5 text-xs font-medium text-white shadow-[var(--bm-shadow-brand)]">
            <Scissors className="h-3.5 w-3.5" />
            <span>{skipNotice}</span>
          </div>
        </div>
      )}

      {/* Fullscreen Immersive Now-Playing View (Desktop & Mobile) */}
      {playerMounted && currentTrack && (
        <div
          onTouchStart={handlePlayerTouchStart}
          onTouchMove={handlePlayerTouchMove}
          onTouchEnd={handlePlayerTouchEnd}
          onTouchCancel={handlePlayerTouchEnd}
          style={{
            transform: swipeX > 0 ? `translate3d(${swipeX}px, 0, 0)` : undefined,
            borderRadius: swipeX > 0 ? `${Math.min(28, swipeX * 0.2)}px` : undefined,
            transition: swipingDismissX
              ? 'none'
              : 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1), border-radius 260ms ease',
            animation: swipingDismissX || swipeX > 0 ? 'none' : undefined,
          }}
          className={`fixed inset-0 z-40 flex flex-col overflow-hidden bg-[var(--bm-bg-app)] ${
            playerClosing ? 'bm-player-exit pointer-events-none' : 'bm-player-enter'
          }`}
        >
          {/* Soft ambient blurred cover backdrop (deferred & GPU-composited to avoid track-swap jank) */}
          {deferredCover && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 scale-115 opacity-15 blur-2xl will-change-transform"
              style={{
                backgroundImage: `url(${deferredCover})`,
                backgroundSize: 'cover',
                backgroundPosition: 'center',
                transform: 'translateZ(0)',
              }}
            />
          )}

          {/* Ambient Sparse Danmaku Layer (top 3 lanes, clear of center vinyl) */}
          <DanmakuOverlay
            cid={currentTrack.cid}
            currentTime={displayTime}
            playing={isPlaying}
            enabled={danmakuEnabled}
          />

          {/* Top Bar */}
          <header
            data-tauri-drag-region
            className="relative z-20 flex shrink-0 items-center justify-between gap-2 px-4 sm:px-5 pb-2.5 pt-[max(12px,calc(env(safe-area-inset-top,0px)+8px))]"
          >
            <IconButton
              size="md"
              className="shrink-0"
              onClick={() => setExpanded(false)}
              aria-label="收起播放页"
            >
              <ChevronDown className="h-5 w-5" />
            </IconButton>
            <div className="flex min-w-0 flex-1 items-center justify-center gap-1.5 overflow-hidden">
              {qualityLabel && (
                <Badge className="shrink-0 whitespace-nowrap">
                  {compactQualityLabel(qualityLabel)}
                </Badge>
              )}
              {autoSkipIntroOutro && skipSegments.length > 0 && (
                <Badge variant="neutral" className="hidden sm:inline-flex shrink-0">
                  已识别 {skipSegments.length} 段片头/片尾
                </Badge>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <Tooltip content={showLyrics ? '切回黑胶 / 封面' : '显示 AI / CC 字幕歌词'}>
                <IconButton
                  size="md"
                  active={showLyrics}
                  onClick={() => setShowLyrics((prev) => !prev)}
                  aria-label="切换歌词"
                >
                  <span className="text-xs font-bold leading-none">词</span>
                </IconButton>
              </Tooltip>
              <Tooltip content={danmakuEnabled ? '关闭氛围弹幕' : '开启氛围弹幕'}>
                <IconButton
                  size="md"
                  active={danmakuEnabled}
                  onClick={toggleDanmaku}
                  aria-label="切换弹幕"
                >
                  <span className="text-xs font-bold leading-none">弹</span>
                </IconButton>
              </Tooltip>
              <Tooltip content="去 B站看原视频">
                <IconButton
                  size="md"
                  onClick={() =>
                    void biliApi.openBiliVideo(currentTrack.bvid, currentTrack.page)
                  }
                  aria-label="去 B站看原视频"
                >
                  <ExternalLink className="h-4 w-4" />
                </IconButton>
              </Tooltip>
              <Tooltip content={artStyle === 'vinyl' ? '切换为方形封面' : '切换为黑胶唱片'}>
                <IconButton
                  size="md"
                  onClick={toggleArtStyle}
                  aria-label="切换唱片样式"
                >
                  {artStyle === 'vinyl' ? (
                    <ImageIcon className="h-4 w-4" />
                  ) : (
                    <Disc3 className="h-4 w-4" />
                  )}
                </IconButton>
              </Tooltip>
              <IconButton
                size="md"
                active={queueSheetOpen}
                onClick={() => setQueueSheetOpen(!queueSheetOpen)}
                aria-label="播放队列"
              >
                <ListMusic className="h-5 w-5" />
              </IconButton>
              <Tooltip content="更多工具（倍速 / 睡眠定时 / 裁剪）">
                <IconButton
                  size="md"
                  active={
                    trimPanelOpen ||
                    playbackRate !== 1 ||
                    sleepTimer !== null ||
                    currentTrim?.startSec != null ||
                    currentTrim?.endSec != null
                  }
                  onClick={() => setTrimPanelOpen(true)}
                  aria-label="更多播放工具"
                >
                  <MoreHorizontal className="h-5 w-5" />
                </IconButton>
              </Tooltip>
            </div>
          </header>

          {/* Body: 3-Slide Short-Video Vertical Swipe Viewport (zero-rerender GPU rail + pre-warmed slides) */}
          <div
            ref={expandedBodyRef}
            className="relative z-10 flex-1 min-h-0 overflow-hidden"
          >
            <div
              ref={trackRailRef}
              className="relative h-full w-full will-change-transform"
              style={{ transform: 'translate3d(0, 0, 0)' }}
            >
              {/* Slide Above (-100%): Pre-warmed Previous Track Preview */}
              {prevPreviewTrack && (
                <div
                  aria-hidden="true"
                  style={{ contain: 'layout style paint' }}
                  className="pointer-events-none absolute inset-x-0 bottom-full flex h-full flex-col items-center justify-center px-5 sm:px-6 pt-2 pb-[calc(24px+env(safe-area-inset-bottom,0px))]"
                >
                  <div className="flex w-full max-w-sm flex-col items-center opacity-95">
                    {artStyle === 'vinyl' ? (
                      <VinylDisc
                        src={prevPreviewTrack.cover}
                        alt={prevPreviewTrack.title}
                        playing={false}
                      />
                    ) : (
                      <div className="h-64 w-64 sm:h-72 sm:w-72 overflow-hidden rounded-3xl shadow-[var(--bm-shadow-md)] ring-1 ring-black/8 bg-[var(--bm-brand-soft)]">
                        {prevPreviewTrack.cover && (
                          <img
                            src={prevPreviewTrack.cover}
                            alt={prevPreviewTrack.title}
                            decoding="async"
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        )}
                      </div>
                    )}
                    <div className="mt-6 w-full text-center">
                      <h2 className="line-clamp-2 text-lg font-bold text-[var(--bm-text-primary)]">
                        {prevPreviewTrack.title}
                      </h2>
                      <p className="mt-1.5 text-xs text-[var(--bm-text-secondary)]">
                        {prevPreviewTrack.author} · {prevPreviewTrack.bvid}
                      </p>
                    </div>
                    {/* Pixel-matched control area spacer so vinyl & title align 0px with center slide */}
                    <div className="mt-6 w-full space-y-1 opacity-45">
                      <div className="h-1.5 w-full rounded-full bg-[var(--bm-border)]" />
                      <div className="flex justify-between text-[11px] tabular-nums text-[var(--bm-text-muted)]">
                        <span>0:00</span>
                        <span>{formatDuration(prevPreviewTrack.duration)}</span>
                      </div>
                    </div>
                    <div className="mt-5 flex h-14 items-center justify-center gap-5 opacity-40">
                      <Repeat className="h-5 w-5 text-[var(--bm-text-muted)]" />
                      <SkipBack className="h-5 w-5 fill-current text-[var(--bm-text-muted)]" />
                      <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[var(--bm-brand)] text-white">
                        <Play className="h-6 w-6 fill-current translate-x-[1.5px]" />
                      </div>
                      <SkipForward className="h-5 w-5 fill-current text-[var(--bm-text-muted)]" />
                      <Volume2 className="h-5 w-5 text-[var(--bm-text-muted)]" />
                    </div>
                  </div>
                </div>
              )}

              {/* Center Slide (0%): Current Active Track */}
              <div className="flex h-full w-full flex-col md:flex-row items-center justify-center gap-6 md:gap-14 overflow-y-auto px-5 sm:px-6 pt-2 pb-[calc(24px+env(safe-area-inset-bottom,0px))]">
                {/* Left / Top: Rotating Vinyl CD, Modern Cover, or Synced AI/CC Lyrics */}
                <div className="flex w-full max-w-sm flex-col items-center">
              {showLyrics ? (
                <LyricsView
                  bvid={currentTrack.bvid}
                  cid={currentTrack.cid}
                  title={currentTrack.title}
                  author={currentTrack.author}
                  currentTime={displayTime}
                  onSeek={(t) => {
                    if (audioRef.current) {
                      audioRef.current.currentTime = t;
                      setCurrentTime(t);
                    }
                  }}
                />
              ) : artStyle === 'vinyl' ? (
                <VinylDisc
                  src={currentTrack.cover}
                  alt={currentTrack.title}
                  playing={isPlaying}
                  onClick={handleArtworkClick}
                />
              ) : (
                <div
                  onClick={handleArtworkClick}
                  className="h-64 w-64 sm:h-72 sm:w-72 overflow-hidden rounded-3xl shadow-[var(--bm-shadow-md)] ring-1 ring-black/8 bg-[var(--bm-brand-soft)] cursor-pointer"
                >
                  {currentTrack.cover && (
                    <img
                      src={currentTrack.cover}
                      alt={currentTrack.title}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  )}
                </div>
              )}

              <div className="mt-6 w-full text-center">
                <h2 className="line-clamp-2 text-lg font-bold text-[var(--bm-text-primary)]">
                  {currentTrack.title}
                </h2>
                <div className="mt-1.5 flex flex-wrap items-center justify-center gap-2 text-xs text-[var(--bm-text-secondary)]">
                  {currentTrack.authorMid ? (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          if (currentTrack.authorMid && onOpenArtist) {
                            setExpanded(false);
                            onOpenArtist(currentTrack.authorMid, currentTrack.author);
                          }
                        }}
                        className="font-medium text-[var(--bm-text-secondary)] hover:text-[var(--bm-brand)] hover:underline cursor-pointer"
                      >
                        {currentTrack.author}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (!currentTrack.authorMid) return;
                          void toggleFavoriteArtist({
                            mid: currentTrack.authorMid,
                            name: currentTrack.author,
                            face: '',
                            sign: null,
                          });
                        }}
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors cursor-pointer ${
                          favoriteArtists.some((a) => a.mid === currentTrack.authorMid)
                            ? 'border-[var(--bm-brand)]/40 bg-[var(--bm-brand-soft)] text-[var(--bm-brand)]'
                            : 'border-[var(--bm-border)] bg-[var(--bm-bg-subtle)] text-[var(--bm-text-secondary)] hover:border-[var(--bm-brand)]/40 hover:text-[var(--bm-brand)]'
                        }`}
                      >
                        <Star
                          className={`h-3 w-3 ${
                            favoriteArtists.some((a) => a.mid === currentTrack.authorMid)
                              ? 'fill-current'
                              : ''
                          }`}
                        />
                        {favoriteArtists.some((a) => a.mid === currentTrack.authorMid)
                          ? '已收藏 UP'
                          : '收藏 UP'}
                      </button>
                    </>
                  ) : (
                    <span>{currentTrack.author}</span>
                  )}
                  <span className="text-[var(--bm-text-muted)]">· {currentTrack.bvid}</span>
                </div>
              </div>

              {/* Large Progress Bar */}
              <div className="mt-6 w-full space-y-1">
                <Slider
                  value={displayTime}
                  max={effectiveDuration}
                  disabled={!streamUrl}
                  onChange={(val) => setSeekingTime(val)}
                  onCommit={(val) => {
                    setSeekingTime(null);
                    if (audioRef.current) {
                      audioRef.current.currentTime = val;
                      setCurrentTime(val);
                      if (currentTrack) {
                        syncAndroidMediaNotification({
                          title: currentTrack.title,
                          author: currentTrack.author,
                          cover: currentTrack.cover,
                          isPlaying,
                          positionSec: val,
                          durationSec: effectiveDuration,
                        });
                      }
                    }
                  }}
                />
                <div className="flex justify-between text-[11px] tabular-nums text-[var(--bm-text-muted)]">
                  <span>{formatDuration(displayTime)}</span>
                  <span>{formatDuration(effectiveDuration)}</span>
                </div>
              </div>

              {/* Large Transport Controls */}
              <div className="mt-5 flex items-center justify-center gap-5">
                <IconButton
                  size="md"
                  aria-label="切换播放循环模式"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    const nextMode =
                      playMode === 'list' ? 'single' : playMode === 'single' ? 'shuffle' : 'list';
                    togglePlayMode();
                    setSkipNotice(
                      nextMode === 'single'
                        ? '单曲循环'
                        : nextMode === 'shuffle'
                          ? '随机播放'
                          : '列表循环',
                    );
                  }}
                >
                  {playMode === 'single' ? (
                    <Repeat1 className="h-5 w-5" />
                  ) : playMode === 'shuffle' ? (
                    <Shuffle className="h-5 w-5" />
                  ) : (
                    <Repeat className="h-5 w-5" />
                  )}
                </IconButton>

                <IconButton
                  size="lg"
                  onClick={() => void prevTrack()}
                  disabled={queue.length === 0}
                >
                  <SkipBack className="h-5 w-5 fill-current" />
                </IconButton>

                <IconButton
                  variant="brand"
                  size="lg"
                  className="h-14 w-14"
                  onClick={handleTogglePlay}
                  disabled={isLoadingStream}
                >
                  {isLoadingStream ? (
                    <span className="h-5 w-5 animate-spin rounded-full border-2 border-white border-t-transparent" />
                  ) : isPlaying ? (
                    <Pause className="h-6 w-6 fill-current" />
                  ) : (
                    <Play className="h-6 w-6 fill-current translate-x-[1.5px]" />
                  )}
                </IconButton>

                <IconButton
                  size="lg"
                  onClick={() => void nextTrack()}
                  disabled={queue.length === 0}
                >
                  <SkipForward className="h-5 w-5 fill-current" />
                </IconButton>

                <div ref={volumePopoverRef} className="relative">
                  <IconButton
                    size="md"
                    aria-label="调节音量"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      setVolumePopoverOpen((prev) => !prev);
                    }}
                  >
                    {muted || volume === 0 ? (
                      <VolumeX className="h-5 w-5" />
                    ) : (
                      <Volume2 className="h-5 w-5" />
                    )}
                  </IconButton>

                  {volumePopoverOpen && (
                    <div className="absolute bottom-12 right-0 z-40 flex w-48 items-center gap-2.5 rounded-2xl border border-[var(--bm-border)] bg-[var(--bm-bg-elevated)]/95 px-3 py-2.5 shadow-[var(--bm-shadow-float)] backdrop-blur-xl">
                      <button
                        type="button"
                        aria-label={muted || volume === 0 ? '取消静音' : '静音'}
                        onClick={() => setMuted((m) => !m)}
                        className="shrink-0 text-[var(--bm-text-secondary)] hover:text-[var(--bm-brand)] cursor-pointer"
                      >
                        {muted || volume === 0 ? (
                          <VolumeX className="h-4 w-4" />
                        ) : (
                          <Volume2 className="h-4 w-4" />
                        )}
                      </button>
                      <div className="flex-1">
                        <Slider
                          value={Math.round((muted ? 0 : volume) * 100)}
                          max={100}
                          onChange={(val) => {
                            const nextVol = Math.min(1, Math.max(0, val / 100));
                            if (muted && nextVol > 0) setMuted(false);
                            setVolume(nextVol);
                          }}
                          onCommit={(val) => {
                            const nextVol = Math.min(1, Math.max(0, val / 100));
                            if (muted && nextVol > 0) setMuted(false);
                            setVolume(nextVol);
                          }}
                        />
                      </div>
                      <span className="w-8 shrink-0 text-right text-[11px] font-medium tabular-nums text-[var(--bm-text-muted)]">
                        {Math.round((muted ? 0 : volume) * 100)}%
                      </span>
                    </div>
                  )}
                </div>
              </div>

              <Modal
                open={trimPanelOpen}
                onClose={() => setTrimPanelOpen(false)}
                title="播放工具"
                className="max-w-sm"
              >
                <div className="space-y-4">
                  {/* Playback Speed */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--bm-text-primary)]">
                        <Gauge className="h-3.5 w-3.5 text-[var(--bm-brand)]" />
                        播放倍速
                      </span>
                      <span className="tabular-nums font-medium text-[var(--bm-brand)]">
                        {playbackRate}x
                      </span>
                    </div>
                    <div className="grid grid-cols-5 gap-1.5">
                      {[0.75, 1, 1.25, 1.5, 2].map((rate) => (
                        <button
                          key={rate}
                          type="button"
                          onClick={() => setPlaybackRate(rate)}
                          className={`rounded-xl py-1.5 text-xs font-medium tabular-nums transition-colors cursor-pointer ${
                            playbackRate === rate
                              ? 'bg-[var(--bm-brand)] text-white shadow-sm'
                              : 'border border-[var(--bm-border)] bg-[var(--bm-bg-surface)] text-[var(--bm-text-secondary)] hover:text-[var(--bm-text-primary)]'
                          }`}
                        >
                          {rate}x
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Sleep Timer */}
                  <div className="space-y-2 border-t border-[var(--bm-border)] pt-3.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--bm-text-primary)]">
                        <Timer className="h-3.5 w-3.5 text-[var(--bm-brand)]" />
                        睡眠定时
                      </span>
                      <span className="tabular-nums text-[var(--bm-brand)]">
                        {sleepTimer?.mode === 'after_track'
                          ? '本首播完后暂停'
                          : sleepRemainingSec !== null
                            ? `剩余 ${formatDuration(sleepRemainingSec)}`
                            : '未开启'}
                      </span>
                    </div>
                    <div className="grid grid-cols-5 gap-1.5">
                      {[
                        { label: '关闭', val: 0 },
                        { label: '15分', val: 15 },
                        { label: '30分', val: 30 },
                        { label: '60分', val: 60 },
                        { label: '本首', val: -1 },
                      ].map((opt) => {
                        const active =
                          (opt.val === 0 && sleepTimer === null) ||
                          (opt.val === -1 && sleepTimer?.mode === 'after_track') ||
                          (opt.val > 0 && sleepTimer?.mode === 'duration');
                        return (
                          <button
                            key={opt.label}
                            type="button"
                            onClick={() => {
                              if (opt.val === 0) clearSleepTimer();
                              else if (opt.val === -1) setSleepTimerAfterTrack();
                              else setSleepTimerMinutes(opt.val);
                            }}
                            className={`rounded-xl py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                              active && opt.val !== 0
                                ? 'bg-[var(--bm-brand)] text-white shadow-sm'
                                : 'border border-[var(--bm-border)] bg-[var(--bm-bg-surface)] text-[var(--bm-text-secondary)] hover:text-[var(--bm-text-primary)]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Custom Intro / Outro Trim */}
                  <div className="space-y-2.5 border-t border-[var(--bm-border)] pt-3.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--bm-text-primary)]">
                        <Scissors className="h-3.5 w-3.5 text-[var(--bm-brand)]" />
                        单曲片头 / 片尾裁剪
                      </span>
                      <span className="tabular-nums text-[var(--bm-brand)] font-medium">
                        {currentTrim?.startSec != null
                          ? formatDuration(currentTrim.startSec)
                          : '默认'}{' '}
                        →{' '}
                        {currentTrim?.endSec != null
                          ? formatDuration(currentTrim.endSec)
                          : '结尾'}
                      </span>
                    </div>
                    <div className="rounded-xl border border-[var(--bm-border)] bg-[var(--bm-bg-surface)] px-3 py-2 text-xs text-[var(--bm-text-secondary)] flex items-center justify-between">
                      <span className="text-[var(--bm-text-muted)]">当前播放位置</span>
                      <span className="font-semibold tabular-nums text-[var(--bm-text-primary)]">
                        {formatDuration(displayTime)} / {formatDuration(effectiveDuration)}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <Button
                        size="sm"
                        variant="soft"
                        onClick={() =>
                          void setCurrentTrackTrim(
                            Math.floor(displayTime),
                            currentTrim?.endSec ?? null,
                          )
                        }
                      >
                        设为起点
                      </Button>
                      <Button
                        size="sm"
                      variant="soft"
                      onClick={() =>
                        void setCurrentTrackTrim(
                          currentTrim?.startSec ?? null,
                          Math.floor(displayTime),
                        )
                      }
                    >
                      设为终点
                    </Button>
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    {currentTrim?.startSec != null || currentTrim?.endSec != null ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => void clearCurrentTrackTrim()}
                      >
                        重置裁剪
                      </Button>
                    ) : (
                      <span className="text-[11px] text-[var(--bm-text-muted)]">
                        自动跳过片头/片尾时生效
                      </span>
                    )}
                    <Button size="sm" variant="primary" onClick={() => setTrimPanelOpen(false)}>
                      完成
                    </Button>
                  </div>
                  </div>
                </div>
              </Modal>
            </div>

            {/* Desktop Right Panel: Bilibili Related Recommendations */}
            {recommended.length > 0 && (
              <div className="hidden md:block w-full max-w-sm space-y-3 rounded-2xl border border-[var(--bm-border)] bg-[var(--bm-bg-elevated)]/80 p-4 backdrop-blur-md">
                <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[var(--bm-text-secondary)]">
                  <span className="flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-[var(--bm-brand)]" />
                    <span>B站相似推荐</span>
                  </span>
                  <button
                    type="button"
                    disabled={loadingRelated}
                    onClick={() => void refreshRelatedForCurrent(true)}
                    className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium text-[var(--bm-text-muted)] transition-colors hover:bg-[var(--bm-bg-hover)] hover:text-[var(--bm-brand)] disabled:opacity-50 cursor-pointer"
                  >
                    <RefreshCw className={`h-3 w-3 ${loadingRelated ? 'animate-spin' : ''}`} />
                    <span>换一批</span>
                  </button>
                </div>
                <div className="space-y-1">
                  {recommended.map((item) => {
                    const isCurrent = currentTrack?.bvid === item.bvid;
                    return (
                      <div
                        key={item.id}
                        onClick={() => void addTracks([item], true, { preserveRelated: true })}
                        className={`flex items-center justify-between gap-2.5 rounded-xl px-2 py-1.5 transition-colors cursor-pointer ${
                          isCurrent
                            ? 'bg-[var(--bm-brand-soft)]'
                            : 'hover:bg-[var(--bm-bg-hover)]'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <CoverArt src={item.cover} alt={item.title} size="sm" />
                          <div className="min-w-0">
                            <p
                              className={`truncate text-xs font-medium ${
                                isCurrent
                                  ? 'text-[var(--bm-brand)]'
                                  : 'text-[var(--bm-text-primary)]'
                              }`}
                            >
                              {item.title}
                            </p>
                            <p className="truncate text-[11px] text-[var(--bm-text-muted)]">
                              {item.author}
                            </p>
                          </div>
                        </div>
                        <span className="shrink-0 text-[11px] tabular-nums text-[var(--bm-text-muted)]">
                          {isCurrent ? '播放中' : formatDuration(item.duration)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
              </div>

              {/* Slide Below (+100%): Pre-warmed Next Track Preview */}
              {nextPreviewTrack && (
                <div
                  aria-hidden="true"
                  style={{ contain: 'layout style paint' }}
                  className="pointer-events-none absolute inset-x-0 top-full flex h-full flex-col items-center justify-center px-5 sm:px-6 pt-2 pb-[calc(24px+env(safe-area-inset-bottom,0px))]"
                >
                  <div className="flex w-full max-w-sm flex-col items-center opacity-95">
                    {artStyle === 'vinyl' ? (
                      <VinylDisc
                        src={nextPreviewTrack.cover}
                        alt={nextPreviewTrack.title}
                        playing={false}
                      />
                    ) : (
                      <div className="h-64 w-64 sm:h-72 sm:w-72 overflow-hidden rounded-3xl shadow-[var(--bm-shadow-md)] ring-1 ring-black/8 bg-[var(--bm-brand-soft)]">
                        {nextPreviewTrack.cover && (
                          <img
                            src={nextPreviewTrack.cover}
                            alt={nextPreviewTrack.title}
                            decoding="async"
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        )}
                      </div>
                    )}
                    <div className="mt-6 w-full text-center">
                      <h2 className="line-clamp-2 text-lg font-bold text-[var(--bm-text-primary)]">
                        {nextPreviewTrack.title}
                      </h2>
                      <p className="mt-1.5 text-xs text-[var(--bm-text-secondary)]">
                        {nextPreviewTrack.author} · {nextPreviewTrack.bvid}
                      </p>
                    </div>
                    {/* Pixel-matched control area spacer so vinyl & title align 0px with center slide */}
                    <div className="mt-6 w-full space-y-1 opacity-45">
                      <div className="h-1.5 w-full rounded-full bg-[var(--bm-border)]" />
                      <div className="flex justify-between text-[11px] tabular-nums text-[var(--bm-text-muted)]">
                        <span>0:00</span>
                        <span>{formatDuration(nextPreviewTrack.duration)}</span>
                      </div>
                    </div>
                    <div className="mt-5 flex h-14 items-center justify-center gap-5 opacity-40">
                      <Repeat className="h-5 w-5 text-[var(--bm-text-muted)]" />
                      <SkipBack className="h-5 w-5 fill-current text-[var(--bm-text-muted)]" />
                      <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[var(--bm-brand)] text-white">
                        <Play className="h-6 w-6 fill-current translate-x-[1.5px]" />
                      </div>
                      <SkipForward className="h-5 w-5 fill-current text-[var(--bm-text-muted)]" />
                      <Volume2 className="h-5 w-5 text-[var(--bm-text-muted)]" />
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
          {/* Mobile Right-Middle Edge Arrow Trigger for Related Recommendations Drawer */}
          <button
            type="button"
            onClick={() => setRelatedSheetOpen(true)}
            aria-label="展开相似推荐列表"
            className="fixed right-0 top-1/2 z-30 flex md:hidden h-14 w-7 -translate-y-1/2 items-center justify-center rounded-l-2xl border border-r-0 border-[var(--bm-border)] bg-[var(--bm-bg-elevated)]/80 text-[var(--bm-text-secondary)] shadow-[var(--bm-shadow-float)] backdrop-blur-xl transition-all hover:text-[var(--bm-brand)] active:scale-95 cursor-pointer"
          >
            <ChevronLeft className="h-4 w-4" strokeWidth={2.2} />
          </button>

          {/* Mobile Related Recommendations Drawer */}
          <Sheet
            open={relatedSheetOpen}
            onOpenChange={setRelatedSheetOpen}
            title="B站相似推荐"
            description="点击直接听歌 · 保留当前推荐列表"
            headerAction={
              <Button
                size="sm"
                variant="ghost"
                disabled={loadingRelated}
                icon={<RefreshCw className={`h-3.5 w-3.5 ${loadingRelated ? 'animate-spin' : ''}`} />}
                onClick={() => void refreshRelatedForCurrent(true)}
              >
                换一批
              </Button>
            }
          >
            {recommended.length === 0 ? (
              <div className="py-12 text-center text-xs text-[var(--bm-text-muted)]">
                {loadingRelated ? '正在加载相似推荐...' : '暂无相似推荐，可点右上角换一批'}
              </div>
            ) : (
              <div className="space-y-1.5">
                {recommended.map((item) => {
                  const isCurrent = currentTrack?.bvid === item.bvid;
                  return (
                    <div
                      key={item.id}
                      onClick={() => {
                        void addTracks([item], true, { preserveRelated: true });
                        setRelatedSheetOpen(false);
                      }}
                      className={`flex items-center justify-between gap-2.5 rounded-xl px-2.5 py-2 transition-colors cursor-pointer ${
                        isCurrent
                          ? 'bg-[var(--bm-brand-soft)]'
                          : 'hover:bg-[var(--bm-bg-hover)]'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <CoverArt src={item.cover} alt={item.title} size="sm" />
                        <div className="min-w-0">
                          <p
                            className={`truncate text-xs font-medium ${
                              isCurrent
                                ? 'text-[var(--bm-brand)]'
                                : 'text-[var(--bm-text-primary)]'
                            }`}
                          >
                            {item.title}
                          </p>
                          <p className="truncate text-[11px] text-[var(--bm-text-muted)]">
                            {item.author}
                          </p>
                        </div>
                      </div>
                      <span className="shrink-0 text-[11px] tabular-nums text-[var(--bm-text-muted)]">
                        {formatDuration(item.duration)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </Sheet>
        </div>
      )}

      <footer className="relative z-20 hidden md:block shrink-0 border-t border-[var(--bm-border)] bg-[var(--bm-bg-player)] backdrop-blur-xl">
        {/* Desktop 3-Column Player (>= md) */}
        <div className="hidden h-[78px] md:grid grid-cols-[1fr_minmax(320px,480px)_1fr] items-center gap-4 px-5">
          {/* Left: Now Playing (click cover to open immersive view) */}
          <div className="flex min-w-0 items-center gap-3">
            <Tooltip content={currentTrack ? '展开沉浸播放页' : '等待播放'}>
              <div
                onClick={() => currentTrack && setExpanded(true)}
                className={currentTrack ? 'group relative cursor-pointer' : ''}
              >
                <CoverArt src={currentTrack?.cover} alt={currentTrack?.title} size="md" />
                {currentTrack && (
                  <div className="absolute inset-0 flex items-center justify-center rounded-xl bg-black/35 opacity-0 transition-opacity group-hover:opacity-100">
                    <Maximize2 className="h-4 w-4 text-white" />
                  </div>
                )}
              </div>
            </Tooltip>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <p className="truncate text-[13px] font-semibold text-[var(--bm-text-primary)]">
                  {currentTrack ? currentTrack.title : '等待播放'}
                </p>
                {qualityLabel && (
                  <Badge className="shrink-0 whitespace-nowrap">
                    {compactQualityLabel(qualityLabel)}
                  </Badge>
                )}
              </div>
              <p className="mt-0.5 truncate text-xs text-[var(--bm-text-muted)]">
                {currentTrack ? currentTrack.author : '搜索歌曲或粘贴 BV 号开始听歌'}
              </p>
            </div>
            {currentTrack && (
              <Tooltip content="去 B站看原视频">
                <IconButton
                  size="sm"
                  onClick={() =>
                    void biliApi.openBiliVideo(currentTrack.bvid, currentTrack.page)
                  }
                  aria-label="去 B站看原视频"
                >
                  <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.9} />
                </IconButton>
              </Tooltip>
            )}
          </div>

          {/* Center: Transport Controls + Progress Bar */}
          <div className="flex flex-col items-center gap-1">
            <div className="flex items-center gap-2.5">
              <Tooltip
                content={
                  playMode === 'list'
                    ? '列表循环'
                    : playMode === 'single'
                      ? '单曲循环'
                      : '随机播放'
                }
              >
                <IconButton
                  size="sm"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    const nextMode =
                      playMode === 'list' ? 'single' : playMode === 'single' ? 'shuffle' : 'list';
                    togglePlayMode();
                    setSkipNotice(
                      nextMode === 'single'
                        ? '单曲循环'
                        : nextMode === 'shuffle'
                          ? '随机播放'
                          : '列表循环',
                    );
                  }}
                >
                  {playMode === 'single' ? (
                    <Repeat1 className="h-4 w-4" strokeWidth={2} />
                  ) : playMode === 'shuffle' ? (
                    <Shuffle className="h-4 w-4" strokeWidth={2} />
                  ) : (
                    <Repeat className="h-4 w-4" strokeWidth={1.85} />
                  )}
                </IconButton>
              </Tooltip>

              <IconButton
                size="sm"
                onClick={() => void prevTrack()}
                disabled={queue.length === 0}
              >
                <SkipBack className="h-4 w-4 fill-current" strokeWidth={1.75} />
              </IconButton>

              <IconButton
                variant="brand"
                size="lg"
                onClick={handleTogglePlay}
                disabled={!currentTrack || isLoadingStream}
                aria-label={isPlaying ? 'Pause' : 'Play'}
              >
                {isLoadingStream ? (
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                ) : isPlaying ? (
                  <Pause className="h-4 w-4 fill-current" />
                ) : (
                  <Play className="h-4 w-4 fill-current translate-x-[1px]" />
                )}
              </IconButton>

              <IconButton
                size="sm"
                onClick={() => void nextTrack()}
                disabled={queue.length === 0}
              >
                <SkipForward className="h-4 w-4 fill-current" strokeWidth={1.75} />
              </IconButton>

              <div className="w-7" aria-hidden="true" />
            </div>

            <div className="flex w-full items-center gap-2.5">
              <span className="w-10 text-right text-[11px] font-medium tabular-nums text-[var(--bm-text-muted)]">
                {formatDuration(displayTime)}
              </span>
              <Slider
                value={displayTime}
                max={effectiveDuration}
                disabled={!streamUrl}
                onChange={(val) => setSeekingTime(val)}
                onCommit={(val) => {
                  setSeekingTime(null);
                  if (audioRef.current) {
                    audioRef.current.currentTime = val;
                    setCurrentTime(val);
                  }
                }}
              />
              <span className="w-10 text-[11px] font-medium tabular-nums text-[var(--bm-text-muted)]">
                {formatDuration(effectiveDuration)}
              </span>
            </div>
          </div>

          {/* Right: Volume & Queue Drawer */}
          <div className="flex items-center justify-end gap-2">
            <IconButton size="sm" onClick={() => setMuted((m) => !m)} aria-label="Mute">
              {muted || volume === 0 ? (
                <VolumeX className="h-4 w-4" strokeWidth={1.85} />
              ) : (
                <Volume2 className="h-4 w-4" strokeWidth={1.85} />
              )}
            </IconButton>
            <div className="w-24">
              <Slider
                value={muted ? 0 : volume}
                max={1}
                onChange={(v) => {
                  setMuted(false);
                  setVolume(v);
                }}
                onCommit={(v) => setVolume(v)}
              />
            </div>
            {onToggleMiniMode && (
              <Tooltip content="迷你悬浮窗">
                <IconButton
                  size="md"
                  onClick={onToggleMiniMode}
                  aria-label="迷你悬浮窗"
                >
                  <PictureInPicture2 className="h-4 w-4" strokeWidth={1.85} />
                </IconButton>
              </Tooltip>
            )}
            <Tooltip content={`播放队列 (${queue.length})`}>
              <IconButton
                size="md"
                active={queueSheetOpen}
                onClick={() => setQueueSheetOpen(!queueSheetOpen)}
                aria-label="Queue"
              >
                <ListMusic className="h-4 w-4" strokeWidth={1.85} />
              </IconButton>
            </Tooltip>
          </div>
        </div>
      </footer>
    </>
  );
}
