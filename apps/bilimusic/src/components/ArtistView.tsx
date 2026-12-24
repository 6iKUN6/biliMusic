import { useCallback, useEffect, useMemo, useRef, useState, type TouchEvent } from 'react';
import { ArrowLeft, Heart, Loader2, Play, Search, Star, X } from 'lucide-react';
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
  const [loadingMore, setLoadingMore] = useState(false);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [keywordInput, setKeywordInput] = useState('');
  const [activeKeyword, setActiveKeyword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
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
  const defaultPlaylist = playlists[0];
  const defaultPlaylistId = defaultPlaylist?.id ?? 'favorites';
  const favoritedBvids = useMemo(
    () => new Set((defaultPlaylist?.tracks ?? []).map((t) => t.bvid)),
    [defaultPlaylist],
  );

  const fetchVideosPage = useCallback(
    async (targetPage: number, kw: string, append: boolean) => {
      if (append) {
        setLoadingMore(true);
      } else {
        setLoadingVideos(true);
      }
      setError(null);
      try {
        const arcs = await biliApi.getArtistVideos(mid, targetPage, kw || undefined);
        setVideos((prev) => {
          if (!append) return arcs;
          const seen = new Set(prev.map((v) => v.bvid));
          return [...prev, ...arcs.filter((v) => !seen.has(v.bvid))];
        });
        setPage(targetPage);
        setHasMore(arcs.length >= 25);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        if (!append) setHasMore(false);
      } finally {
        if (append) {
          setLoadingMore(false);
        } else {
          setLoadingVideos(false);
        }
      }
    },
    [mid],
  );

  useEffect(() => {
    let cancelled = false;
    setLoadingProfile(true);
    setKeywordInput('');
    setActiveKeyword('');
    setVideos([]);
    setPage(1);
    setHasMore(false);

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

    void loadProfile();
    void fetchVideosPage(1, '', false);
    return () => {
      cancelled = true;
    };
  }, [mid, syncFavoriteArtistProfile, fetchVideosPage]);

  const handleSearchSubmit = () => {
    searchInputRef.current?.blur();
    const kw = keywordInput.trim();
    setActiveKeyword(kw);
    void fetchVideosPage(1, kw, false);
  };

  const handleClearSearch = () => {
    setKeywordInput('');
    if (activeKeyword) {
      setActiveKeyword('');
      void fetchVideosPage(1, '', false);
    }
  };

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

      {/* Search within Artist's Videos */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--bm-text-muted)]" />
          <input
            ref={searchInputRef}
            type="search"
            enterKeyHint="search"
            value={keywordInput}
            onChange={(e) => setKeywordInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleSearchSubmit();
              }
            }}
            placeholder={`搜索 ${artist?.name || '该 UP 主'} 的投稿作品...`}
            className="h-9 w-full rounded-xl border border-[var(--bm-border)] bg-[var(--bm-bg-elevated)] pl-8 pr-8 text-xs text-[var(--bm-text-primary)] placeholder:text-[var(--bm-text-muted)] focus:border-[var(--bm-brand)] focus:outline-none"
          />
          {keywordInput && (
            <button
              type="button"
              onClick={handleClearSearch}
              aria-label="清除搜索"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--bm-text-muted)] hover:text-[var(--bm-text-primary)] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <Button size="sm" variant="soft" onClick={handleSearchSubmit}>
          搜索
        </Button>
      </div>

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
          title={activeKeyword ? `未找到包含「${activeKeyword}」的作品` : '暂无可播放投稿'}
          description={
            activeKeyword
              ? '换个关键词试试，或清空搜索查看该 UP 主的全部作品。'
              : '可能触发了 B站访客频率限制，扫码登录后通常可正常查看全部投稿。'
          }
          action={
            activeKeyword ? (
              <Button size="sm" variant="soft" onClick={handleClearSearch}>
                查看全部投稿
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-3">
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
                      active={favoritedBvids.has(item.bvid)}
                      className={
                        favoritedBvids.has(item.bvid)
                          ? 'opacity-100'
                          : 'md:opacity-0 md:group-hover:opacity-100 transition-opacity'
                      }
                      aria-label={favoritedBvids.has(item.bvid) ? '已收藏到歌单' : '收藏到歌单'}
                      onClick={(e) => {
                        e.stopPropagation();
                        void addVideoToPlaylistByBvid(defaultPlaylistId, item.bvid);
                      }}
                    >
                      <Heart
                        className={`h-4 w-4 ${favoritedBvids.has(item.bvid) ? 'fill-current' : ''}`}
                        strokeWidth={1.85}
                      />
                    </IconButton>
                  </div>
                </div>
              </TrackContextMenu>
            ))}
          </div>

          {/* Pagination Footer */}
          <div className="flex justify-center pt-1">
            {hasMore ? (
              <Button
                variant="outline"
                size="sm"
                disabled={loadingMore}
                icon={loadingMore ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : undefined}
                onClick={() => void fetchVideosPage(page + 1, activeKeyword, true)}
              >
                {loadingMore ? '加载中...' : '加载更多投稿'}
              </Button>
            ) : (
              <span className="text-[11px] text-[var(--bm-text-muted)]">
                已加载全部 {videos.length} 条投稿
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
