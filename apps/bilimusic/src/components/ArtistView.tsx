import { useEffect, useRef, useState, type TouchEvent } from 'react';
import { ArrowLeft, Heart, Play, Star } from 'lucide-react';
import {
  formatDuration,
  formatPlayCount,
  type Artist,
  type SearchResultItem,
} from '@bili-music/shared';
import {
  Avatar,
  Button,
  CoverArt,
  DetailHeroSkeleton,
  EmptyState,
  IconButton,
  TrackListSkeleton,
} from '@bili-music/ui';
import { biliApi } from '../lib/tauri';
import { usePlayerStore } from '../store/playerStore';
import { TrackContextMenu } from './TrackContextMenu';

interface ArtistViewProps {
  mid: number;
  initialName?: string;
  onBack: () => void;
}

export function ArtistView({ mid, initialName, onBack }: ArtistViewProps) {
  const {
    favoriteArtists,
    playlists,
    toggleFavoriteArtist,
    syncFavoriteArtistProfile,
    playVideoByBvid,
    addVideoToPlaylistByBvid,
  } = usePlayerStore();

  const [artist, setArtist] = useState<Artist | null>(() => {
    const saved = favoriteArtists.find((a) => a.mid === mid);
    if (saved) return saved;
    return initialName ? { mid, name: initialName, face: '', sign: null } : null;
  });
  const [videos, setVideos] = useState<SearchResultItem[]>([]);
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [loadingVideos, setLoadingVideos] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [edgeSwipeX, setEdgeSwipeX] = useState(0);
  const [edgeSwiping, setEdgeSwiping] = useState(false);
  const edgeTouchRef = useRef<{
    startX: number;
    startY: number;
    startTime: number;
    axis: 'none' | 'x' | 'y';
  } | null>(null);

  const handleEdgeTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    const t = e.touches[0];
    if (!t || t.clientX > 44) {
      edgeTouchRef.current = null;
      return;
    }
    edgeTouchRef.current = {
      startX: t.clientX,
      startY: t.clientY,
      startTime: performance.now(),
      axis: 'none',
    };
  };

  const handleEdgeTouchMove = (e: TouchEvent<HTMLDivElement>) => {
    const st = edgeTouchRef.current;
    const t = e.touches[0];
    if (!st || !t) return;
    const dx = t.clientX - st.startX;
    const dy = t.clientY - st.startY;
    if (st.axis === 'none') {
      if (dx > 10 && dx > Math.abs(dy) * 1.25) {
        st.axis = 'x';
        setEdgeSwiping(true);
      } else if (Math.abs(dy) > 10) {
        st.axis = 'y';
        return;
      } else {
        return;
      }
    }
    if (st.axis === 'x') {
      setEdgeSwipeX(Math.max(0, Math.min(180, dx)));
    }
  };

  const handleEdgeTouchEnd = () => {
    const st = edgeTouchRef.current;
    edgeTouchRef.current = null;
    if (!st || st.axis !== 'x') {
      setEdgeSwiping(false);
      setEdgeSwipeX(0);
      return;
    }
    const elapsed = Math.max(1, performance.now() - st.startTime);
    const velocity = edgeSwipeX / elapsed;
    setEdgeSwiping(false);
    if (edgeSwipeX > 76 || velocity > 0.45) {
      setEdgeSwipeX(0);
      onBack();
    } else {
      setEdgeSwipeX(0);
    }
  };

  const isFavorited = favoriteArtists.some((a) => a.mid === mid);
  const defaultPlaylistId = playlists[0]?.id ?? 'favorites';

  useEffect(() => {
    let cancelled = false;
    setLoadingProfile(true);
    setLoadingVideos(true);
    setError(null);

    const loadProfile = async () => {
      try {
        const info = await biliApi.getArtistInfo(mid);
        if (cancelled) return;
        setArtist(info);
        void syncFavoriteArtistProfile(info);
      } catch {
        // Keep initial fallback if card API fails
      } finally {
        if (!cancelled) setLoadingProfile(false);
      }
    };

    const loadVideos = async () => {
      try {
        const arcs = await biliApi.getArtistVideos(mid, 1);
        if (!cancelled) setVideos(arcs);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (!cancelled) setLoadingVideos(false);
      }
    };

    void loadProfile();
    void loadVideos();
    return () => {
      cancelled = true;
    };
  }, [mid, syncFavoriteArtistProfile]);

  return (
    <div
      onTouchStart={handleEdgeTouchStart}
      onTouchMove={handleEdgeTouchMove}
      onTouchEnd={handleEdgeTouchEnd}
      onTouchCancel={handleEdgeTouchEnd}
      style={
        edgeSwipeX > 0 || edgeSwiping
          ? {
              transform: `translate3d(${edgeSwipeX}px, 0, 0)`,
              opacity: Math.max(0.65, 1 - edgeSwipeX / 360),
              transition: edgeSwiping
                ? 'none'
                : 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1), opacity 240ms ease',
            }
          : { transition: 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1), opacity 240ms ease' }
      }
      className="space-y-5"
    >
      {/* Back Button */}
      <div className="flex items-center gap-2">
        <Button
          variant="ghost"
          size="sm"
          icon={<ArrowLeft className="h-4 w-4" />}
          onClick={onBack}
        >
          返回
        </Button>
      </div>

      {/* Artist Hero Card (with Skeleton while profile is fetching) */}
      {loadingProfile && !artist?.face ? (
        <DetailHeroSkeleton mediaShape="circle" />
      ) : (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl border border-[var(--bm-border)] bg-gradient-to-r from-[var(--bm-brand-soft)]/60 to-transparent p-4 sm:p-5">
          <div className="flex items-center gap-4 min-w-0">
            <Avatar src={artist?.face} alt={artist?.name} size="lg" className="h-16 w-16" />
            <div className="min-w-0">
              <h2 className="truncate text-lg font-bold text-[var(--bm-text-primary)]">
                {artist?.name || `UP主 #${mid}`}
              </h2>
              {artist?.sign && (
                <p className="mt-0.5 line-clamp-2 text-xs text-[var(--bm-text-muted)]">
                  {artist.sign}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {artist && (
              <Button
                size="sm"
                variant={isFavorited ? 'soft' : 'primary'}
                disabled={loadingProfile && !artist.face}
                icon={<Star className={`h-3.5 w-3.5 ${isFavorited ? 'fill-current' : ''}`} />}
                onClick={() => void toggleFavoriteArtist(artist)}
              >
                {isFavorited ? '已收藏 UP 主' : '收藏 UP 主'}
              </Button>
            )}
            {videos.length > 0 && (
              <Button
                size="sm"
                variant="outline"
                icon={<Play className="h-3.5 w-3.5 fill-current translate-x-[1px]" />}
                onClick={() => void playVideoByBvid(videos[0].bvid)}
              >
                播放最新
              </Button>
            )}
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-[var(--bm-danger-border)] bg-[var(--bm-danger-soft)] px-4 py-2.5 text-xs text-[var(--bm-danger)]">
          {error}
        </div>
      )}

      {/* Artist Videos */}
      {loadingVideos ? (
        <TrackListSkeleton rows={7} />
      ) : videos.length === 0 ? (
        <EmptyState
          icon={<Star className="h-6 w-6" />}
          title="暂无可播放投稿"
          description="可能触发了 B站访客频率限制，扫码登录后通常可正常查看全部投稿。"
        />
      ) : (
        <div className="space-y-0.5">
          {videos.map((item, idx) => (
            <TrackContextMenu key={item.bvid} bvid={item.bvid}>
              <div
                onClick={() => void playVideoByBvid(item.bvid)}
                className="group flex md:grid md:grid-cols-[40px_1fr_80px_64px] items-center justify-between gap-3 rounded-xl px-2.5 md:px-3 py-2 transition-colors hover:bg-[var(--bm-bg-hover)] cursor-pointer"
              >
                <div className="hidden md:flex items-center justify-center text-xs tabular-nums text-[var(--bm-text-muted)]">
                  <span className="group-hover:hidden">{idx + 1}</span>
                  <Play className="hidden h-3.5 w-3.5 fill-current text-[var(--bm-brand)] group-hover:block translate-x-[1px]" />
                </div>

                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <CoverArt src={item.cover} alt={item.title} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium text-[var(--bm-text-primary)]">
                      {item.title}
                    </p>
                    <p className="mt-0.5 truncate text-[11px] text-[var(--bm-text-muted)]">
                      {formatPlayCount(item.playCount)} 播放 · {formatDuration(item.duration)}
                    </p>
                  </div>
                </div>

                <span className="hidden md:inline text-right text-xs text-[var(--bm-text-muted)]">
                  {formatPlayCount(item.playCount)}
                </span>

                <div className="flex items-center gap-1 md:justify-end shrink-0">
                  <span className="hidden md:inline text-xs tabular-nums text-[var(--bm-text-muted)]">
                    {formatDuration(item.duration)}
                  </span>
                  <IconButton
                    size="sm"
                    className="md:hidden"
                    aria-label="收藏到歌单"
                    onClick={(e) => {
                      e.stopPropagation();
                      void addVideoToPlaylistByBvid(defaultPlaylistId, item.bvid);
                    }}
                  >
                    <Heart className="h-4 w-4" strokeWidth={1.85} />
                  </IconButton>
                </div>
              </div>
            </TrackContextMenu>
          ))}
        </div>
      )}
    </div>
  );
}
