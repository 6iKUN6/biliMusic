import { useEffect, useMemo, useRef, useState, type TouchEvent } from 'react';
import { listen } from '@tauri-apps/api/event';
import {
  Clock,
  Disc3,
  Download,
  FolderHeart,
  Heart,
  Link2,
  ListMusic,
  LogIn,
  LogOut,
  Music2,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {
  extractBvid,
  formatDuration,
  formatPlayCount,
  videoInfoToTracks,
  type AppVersionInfo,
  type FavFolder,
  type FavMediaItem,
  type SearchResultItem,
  type Track,
  type UpdateCheckResult,
  type VideoInfo,
} from '@bili-music/shared';
import {
  Avatar,
  Badge,
  Button,
  CoverArt,
  DetailHeroSkeleton,
  EmptyState,
  IconButton,
  Modal,
  PlayingEqualizer,
  Tooltip,
  TrackListSkeleton,
} from '@bili-music/ui';
import { biliApi, type SearchOrder } from './lib/tauri';
import { registerAndroidBackHandler } from './lib/nativeMedia';
import { usePlayerStore } from './store/playerStore';
import { PlayerBar } from './components/PlayerBar';
import { LoginModal } from './components/LoginModal';
import { QueueSheet } from './components/QueueSheet';
import { TrackContextMenu } from './components/TrackContextMenu';
import { CreatePlaylistModal } from './components/CreatePlaylistModal';
import { BrandLogo, type BrandLogoVariant } from './components/BrandLogo';
import { ThemeToggle } from './components/ThemeToggle';
import { SettingsView } from './components/SettingsView';
import { ArtistView } from './components/ArtistView';
import { SearchBox } from './components/SearchBox';
import { UpdateModal } from './components/UpdateModal';
import { MobileDiscDock } from './components/MobileDiscDock';
import { isDesktopTauri, isMacDesktop, WindowControls } from './components/WindowControls';

type NavView =
  | { type: 'search' }
  | { type: 'import' }
  | { type: 'favorites' }
  | { type: 'history' }
  | { type: 'artists' }
  | { type: 'artist'; mid: number; name?: string }
  | { type: 'playlist'; playlistId: string }
  | { type: 'settings' };

export function App() {
  const {
    queue,
    currentIndex,
    isPlaying,
    error,
    user,
    playlists,
    favoriteArtists,
    playHistory,
    queueSheetOpen,
    playerExpanded,
    bootstrap,
    logout,
    createPlaylist,
    deletePlaylist,
    renamePlaylist,
    toggleFavoriteArtist,
    syncFavoriteArtistProfile,
    removePlayHistoryItem,
    clearPlayHistory,
    addTracks,
    addTrackToPlaylist,
    addTracksToPlaylist,
    removeTrackFromPlaylist,
    addVideoToPlaylistByBvid,
    playVideoByBvid,
    setQueueSheetOpen,
    setPlayerExpanded,
    clearError,
  } = usePlayerStore();

  const [view, setView] = useState<NavView>({ type: 'search' });
  const [loginOpen, setLoginOpen] = useState(false);
  const [createPlaylistOpen, setCreatePlaylistOpen] = useState(false);
  const [logoVariant, setLogoVariant] = useState<BrandLogoVariant>('pink-white');
  const [versionInfo, setVersionInfo] = useState<AppVersionInfo | null>(null);
  const [availableUpdate, setAvailableUpdate] = useState<UpdateCheckResult | null>(null);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [readyHotUpdateVersion, setReadyHotUpdateVersion] = useState<string | null>(null);
  const [miniMode, setMiniMode] = useState(false);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void listen<boolean>('mini-mode-changed', (event) => {
      setMiniMode(Boolean(event.payload));
    })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});
    return () => {
      unlisten?.();
    };
  }, []);

  const handleToggleMiniMode = async () => {
    try {
      const next = await biliApi.setMiniMode(!miniMode);
      setMiniMode(next);
    } catch {
      // ignore on non-desktop targets
    }
  };

  useEffect(() => {
    const fetchVersion = () =>
      biliApi
        .getAppVersionInfo()
        .then((info) => {
          setVersionInfo(info);
          // Safety net: if a hot-update is active on disk but cold start raced back to built-in origin, redirect cleanly
          if (
            !import.meta.env.DEV &&
            info.isHotUpdated &&
            window.location.hostname !== '127.0.0.1'
          ) {
            void biliApi.applyWebUpdate().catch(() => {});
          }
        })
        .catch(() => {});

    void fetchVersion();
    const retryTimer = window.setTimeout(() => {
      void fetchVersion();
    }, 1200);

    const timer = window.setTimeout(() => {
      // Skip automatic startup popup in local dev mode (manual check in Settings still works)
      if (import.meta.env.DEV) return;
      void Promise.all([
        biliApi.checkForUpdate(),
        biliApi.getSetting('ignored_update_version').catch(() => null),
      ])
        .then(async ([res, ignoredVersion]) => {
          setAvailableUpdate(res);
          if (!res.hasUpdate) return;

          // Pure frontend hot-update: download & install silently in background (no blocking modal)
          if (res.updateKind === 'web' && res.webBundleUrl && res.webBundleSha256) {
            try {
              await biliApi.installWebUpdate({
                url: res.webBundleUrl,
                sha256: res.webBundleSha256,
                version: res.latestVersion,
                minNativeVersion: res.minNativeVersion ?? res.nativeVersion,
              });
              setReadyHotUpdateVersion(res.latestVersion);
              void fetchVersion();
            } catch {
              // Silent retry on next launch if transient network error occurs
            }
            return;
          }

          // Native installer upgrade still prompts via UpdateModal unless skipped
          if (ignoredVersion !== res.latestVersion) {
            setUpdateModalOpen(true);
          }
        })
        .catch(() => {});
    }, 3000);
    return () => {
      window.clearTimeout(retryTimer);
      window.clearTimeout(timer);
    };
  }, []);

  // Unified top search / BV input
  const [queryInput, setQueryInput] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchKeyword, setSearchKeyword] = useState('');
  const [searchOrder, setSearchOrder] = useState<SearchOrder>('totalrank');
  const [searchMusicOnly, setSearchMusicOnly] = useState(false);
  const [searchPage, setSearchPage] = useState(1);
  const [hasMoreSearch, setHasMoreSearch] = useState(false);
  const [loadingMoreSearch, setLoadingMoreSearch] = useState(false);
  const [searchResults, setSearchResults] = useState<SearchResultItem[]>([]);
  const [localError, setLocalError] = useState<string | null>(null);

  // Android system back button / edge-back gesture unwinds overlays & navigation cleanly
  useEffect(() => {
    return registerAndroidBackHandler(() => {
      if (loginOpen) {
        setLoginOpen(false);
        return true;
      }
      if (createPlaylistOpen) {
        setCreatePlaylistOpen(false);
        return true;
      }
      if (updateModalOpen) {
        setUpdateModalOpen(false);
        return true;
      }
      if (queueSheetOpen) {
        setQueueSheetOpen(false);
        return true;
      }
      if (playerExpanded) {
        setPlayerExpanded(false);
        return true;
      }
      if (view.type === 'artist') {
        setView({ type: 'artists' });
        return true;
      }
      if (view.type === 'search' && searchResults.length > 0) {
        setSearchResults([]);
        setSearchKeyword('');
        setSearchPage(1);
        setHasMoreSearch(false);
        setQueryInput('');
        return true;
      }
      if (view.type !== 'search') {
        setView({ type: 'search' });
        return true;
      }
      return false;
    });
  }, [
    loginOpen,
    createPlaylistOpen,
    updateModalOpen,
    queueSheetOpen,
    playerExpanded,
    view.type,
    searchResults.length,
    setQueueSheetOpen,
    setPlayerExpanded,
  ]);

  // Daily Music Recommendations (Discover Home)
  const [dailyTracks, setDailyTracks] = useState<Track[]>([]);
  const [dailyPage, setDailyPage] = useState(1);
  const [loadingDaily, setLoadingDaily] = useState(false);
  const seenDailyBvidsRef = useRef<Set<string>>(new Set());
  const refreshedForUserRef = useRef<number | null>(null);

  const readTodaySeenBvids = (): string[] => {
    const todayKey = `bilimusic_daily_seen_${new Date().toISOString().slice(0, 10)}`;
    try {
      const raw = window.localStorage.getItem(todayKey);
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      if (Array.isArray(parsed)) {
        for (const id of parsed) {
          if (typeof id === 'string') seenDailyBvidsRef.current.add(id);
        }
      }
    } catch {
      // ignore storage errors
    }
    return Array.from(seenDailyBvidsRef.current).slice(-80);
  };

  const recordTodaySeenBvids = (tracks: Track[]) => {
    for (const t of tracks) {
      seenDailyBvidsRef.current.add(t.bvid);
    }
    const recent = Array.from(seenDailyBvidsRef.current).slice(-80);
    const todayKey = `bilimusic_daily_seen_${new Date().toISOString().slice(0, 10)}`;
    try {
      window.localStorage.setItem(todayKey, JSON.stringify(recent));
    } catch {
      // ignore
    }
  };

  // Import (BV / URL) view
  const [parsedVideo, setParsedVideo] = useState<VideoInfo | null>(null);
  const [parsedTracks, setParsedTracks] = useState<Track[]>([]);

  // Bilibili Favorites view
  const [favFolders, setFavFolders] = useState<FavFolder[]>([]);
  const [activeFolderId, setActiveFolderId] = useState<number | null>(null);
  const [favMedias, setFavMedias] = useState<FavMediaItem[]>([]);
  const [loadingFavs, setLoadingFavs] = useState(false);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  const loadDailyRecommendations = async (page = 1) => {
    setLoadingDaily(true);
    try {
      const excludeBvids = readTodaySeenBvids();
      const items = await biliApi.getDailyRecommendations(page, excludeBvids);
      setDailyTracks(items);
      setDailyPage(page);
      recordTodaySeenBvids(items);
    } catch {
      // Keep existing tracks on transient failure
    } finally {
      setLoadingDaily(false);
    }
  };

  useEffect(() => {
    void loadDailyRecommendations(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Once user logs in, refresh recommendations with personalized taste
  useEffect(() => {
    if (user && refreshedForUserRef.current !== user.mid) {
      refreshedForUserRef.current = user.mid;
      void loadDailyRecommendations(1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.mid]);

  // Auto-backfill missing avatars for already-saved favorite artists when viewing the artists list
  useEffect(() => {
    if (view.type !== 'artists') return;
    const missing = favoriteArtists.filter((a) => !a.face);
    if (missing.length === 0) return;

    let cancelled = false;
    void (async () => {
      for (const artist of missing) {
        if (cancelled) break;
        try {
          const info = await biliApi.getArtistInfo(artist.mid);
          if (!cancelled && info.face) {
            await syncFavoriteArtistProfile(info);
          }
        } catch {
          // ignore
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [view.type, favoriteArtists, syncFavoriteArtistProfile]);

  useEffect(() => {
    if (view.type !== 'favorites' || !user) return;
    let cancelled = false;

    const loadFolders = async () => {
      setLoadingFavs(true);
      setLocalError(null);
      try {
        const folders = await biliApi.getFavFolders(user.mid);
        if (cancelled) return;
        setFavFolders(folders);
        if (folders.length > 0 && !activeFolderId) {
          setActiveFolderId(folders[0].id);
        }
      } catch (err) {
        if (!cancelled) {
          setLocalError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (!cancelled) setLoadingFavs(false);
      }
    };

    void loadFolders();
    return () => {
      cancelled = true;
    };
  }, [view.type, user, activeFolderId]);

  useEffect(() => {
    if (view.type !== 'favorites' || !activeFolderId) return;
    let cancelled = false;

    const loadMedias = async () => {
      setLoadingFavs(true);
      setLocalError(null);
      try {
        const medias = await biliApi.getFavMedias(activeFolderId, 1);
        if (!cancelled) setFavMedias(medias);
      } catch (err) {
        if (!cancelled) {
          setLocalError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (!cancelled) setLoadingFavs(false);
      }
    };

    void loadMedias();
    return () => {
      cancelled = true;
    };
  }, [view.type, activeFolderId]);

  const executeSearch = async (
    rawInput: string,
    override?: { order?: SearchOrder; musicOnly?: boolean },
  ) => {
    const raw = rawInput.trim();
    if (!raw) return;

    const nextOrder = override?.order ?? searchOrder;
    const nextMusicOnly = override?.musicOnly ?? searchMusicOnly;

    setSearching(true);
    setLocalError(null);
    clearError();

    const bvid = extractBvid(raw);
    try {
      if (bvid || view.type === 'import') {
        const info = await biliApi.parseVideo(raw);
        setParsedVideo(info);
        setParsedTracks(videoInfoToTracks(info));
        setView({ type: 'import' });
      } else {
        const results = await biliApi.searchVideos(raw, 1, {
          order: nextOrder,
          musicOnly: nextMusicOnly,
        });
        setSearchKeyword(raw);
        setSearchPage(1);
        setHasMoreSearch(results.length >= 15);
        setSearchResults(results);
        setView({ type: 'search' });
      }
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    } finally {
      setSearching(false);
    }
  };

  const handleChangeSearchFilter = (next: { order?: SearchOrder; musicOnly?: boolean }) => {
    const nextOrder = next.order ?? searchOrder;
    const nextMusicOnly = next.musicOnly ?? searchMusicOnly;
    setSearchOrder(nextOrder);
    setSearchMusicOnly(nextMusicOnly);
    if (searchKeyword) {
      void executeSearch(searchKeyword, { order: nextOrder, musicOnly: nextMusicOnly });
    }
  };

  const loadMoreSearchResults = async () => {
    if (!searchKeyword || loadingMoreSearch || !hasMoreSearch) return;
    setLoadingMoreSearch(true);
    setLocalError(null);
    const nextPage = searchPage + 1;
    try {
      const more = await biliApi.searchVideos(searchKeyword, nextPage, {
        order: searchOrder,
        musicOnly: searchMusicOnly,
      });
      if (more.length === 0) {
        setHasMoreSearch(false);
      } else {
        setSearchResults((prev) => {
          const seen = new Set(prev.map((item) => item.bvid));
          const unique = more.filter((item) => !seen.has(item.bvid));
          if (unique.length === 0) {
            setHasMoreSearch(false);
          } else {
            setHasMoreSearch(more.length >= 15);
          }
          return [...prev, ...unique];
        });
        setSearchPage(nextPage);
      }
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingMoreSearch(false);
    }
  };

  const currentTrack = currentIndex >= 0 ? queue[currentIndex] : null;
  const activePlaylist =
    view.type === 'playlist'
      ? playlists.find((p) => p.id === view.playlistId) ?? playlists[0] ?? null
      : null;

  const defaultPlaylist = playlists[0];
  const defaultPlaylistId = defaultPlaylist?.id ?? 'favorites';
  const defaultPlaylistName = defaultPlaylist?.name ?? '我喜欢的音乐';

  const favoritedTrackIds = useMemo(
    () => new Set((defaultPlaylist?.tracks ?? []).map((t) => t.id)),
    [defaultPlaylist],
  );
  const favoritedBvids = useMemo(
    () => new Set((defaultPlaylist?.tracks ?? []).map((t) => t.bvid)),
    [defaultPlaylist],
  );

  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [tabJellyKey, setTabJellyKey] = useState(0);
  const prevMobileTabRef = useRef<'discover' | 'library'>('discover');
  const [playlistFilter, setPlaylistFilter] = useState('');
  const [renameModalOpen, setRenameModalOpen] = useState(false);
  const [renameInput, setRenameInput] = useState('');
  const [importingFavFolder, setImportingFavFolder] = useState(false);
  const [searchSwipeX, setSearchSwipeX] = useState(0);
  const [searchSwiping, setSearchSwiping] = useState(false);
  const searchTouchRef = useRef<{
    startX: number;
    startY: number;
    startTime: number;
    axis: 'none' | 'x' | 'y';
  } | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const showToast = (msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 1800);
  };

  useEffect(() => {
    setPlaylistFilter('');
  }, [view.type, view.type === 'playlist' ? view.playlistId : '']);

  const mobileDockTab: 'discover' | 'library' | 'none' =
    view.type === 'settings'
      ? 'none'
      : view.type === 'playlist' ||
          view.type === 'history' ||
          view.type === 'favorites' ||
          view.type === 'artists' ||
          view.type === 'artist'
        ? 'library'
        : 'discover';

  useEffect(() => {
    if (mobileDockTab !== 'none' && mobileDockTab !== prevMobileTabRef.current) {
      prevMobileTabRef.current = mobileDockTab;
      setTabJellyKey((k) => k + 1);
    }
  }, [mobileDockTab]);

  const exitSearchResults = () => {
    setSearchResults([]);
    setSearchKeyword('');
    setSearchPage(1);
    setHasMoreSearch(false);
    setQueryInput('');
  };

  const handleSearchTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    const t = e.touches[0];
    if (!t || t.clientX > 52) {
      searchTouchRef.current = null;
      return;
    }
    searchTouchRef.current = {
      startX: t.clientX,
      startY: t.clientY,
      startTime: performance.now(),
      axis: 'none',
    };
  };

  const handleSearchTouchMove = (e: TouchEvent<HTMLDivElement>) => {
    const st = searchTouchRef.current;
    const t = e.touches[0];
    if (!st || !t) return;
    const dx = t.clientX - st.startX;
    const dy = t.clientY - st.startY;
    if (st.axis === 'none') {
      if (dx > 10 && dx > Math.abs(dy) * 1.2) {
        st.axis = 'x';
        setSearchSwiping(true);
      } else if (Math.abs(dy) > 10) {
        st.axis = 'y';
        return;
      } else {
        return;
      }
    }
    if (st.axis === 'x') {
      setSearchSwipeX(Math.max(0, Math.min(180, dx)));
    }
  };

  const handleSearchTouchEnd = () => {
    const st = searchTouchRef.current;
    searchTouchRef.current = null;
    if (!st || st.axis !== 'x') {
      setSearchSwiping(false);
      setSearchSwipeX(0);
      return;
    }
    const elapsed = Math.max(1, performance.now() - st.startTime);
    const velocity = searchSwipeX / elapsed;
    const dist = searchSwipeX;
    setSearchSwiping(false);
    setSearchSwipeX(0);
    if (dist > 72 || velocity > 0.45) {
      exitSearchResults();
    }
  };

  const handleImportFavFolderToLocal = async () => {
    if (importingFavFolder || favMedias.length === 0) return;
    const activeFolder = favFolders.find((f) => f.id === activeFolderId);
    const folderName = activeFolder?.title?.trim() || 'B站收藏夹';
    setImportingFavFolder(true);
    try {
      const existing = playlists.find((p) => p.name === folderName);
      const target =
        existing ??
        (await createPlaylist(folderName, `从 B站收藏夹「${folderName}」导入`));
      if (!target) {
        showToast('创建本地歌单失败');
        return;
      }
      const tracksToImport: Track[] = favMedias.map((m) => ({
        id: `${m.bvid}_0`,
        bvid: m.bvid,
        aid: m.aid,
        cid: 0,
        title: m.title,
        author: m.author,
        authorMid: m.authorMid,
        cover: m.cover,
        duration: m.duration,
        page: 1,
      }));
      await addTracksToPlaylist(target.id, tracksToImport);
      showToast(`已导入 ${tracksToImport.length} 首到「${target.name}」`);
      setView({ type: 'playlist', playlistId: target.id });
    } finally {
      setImportingFavFolder(false);
    }
  };

  const handleToggleFavoriteTrack = async (track: Track) => {
    if (favoritedTrackIds.has(track.id)) {
      await removeTrackFromPlaylist(defaultPlaylistId, track.id);
      showToast(`已从「${defaultPlaylistName}」移除`);
    } else {
      await addTrackToPlaylist(defaultPlaylistId, track);
      showToast(`已收藏到「${defaultPlaylistName}」`);
    }
  };

  const handleToggleFavoriteBvid = async (bvid: string) => {
    const existing = (defaultPlaylist?.tracks ?? []).filter((t) => t.bvid === bvid);
    if (existing.length > 0) {
      for (const t of existing) {
        await removeTrackFromPlaylist(defaultPlaylistId, t.id);
      }
      showToast(`已从「${defaultPlaylistName}」移除`);
    } else {
      await addVideoToPlaylistByBvid(defaultPlaylistId, bvid);
      showToast(`已收藏到「${defaultPlaylistName}」`);
    }
  };

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[var(--bm-bg-app)]">
      <div className={miniMode ? 'hidden' : 'flex flex-1 min-h-0'}>
        {/* Desktop Sidebar (>= md) */}
        <aside className="hidden md:flex w-[236px] shrink-0 flex-col border-r border-[var(--bm-border)] bg-[var(--bm-bg-sidebar)]">
          {/* Top Drag Safe Area: h-11 for macOS traffic lights, compact h-4 on Windows/Linux */}
          <div
            data-tauri-drag-region
            className={isMacDesktop() ? 'h-11 shrink-0' : 'h-4 shrink-0'}
          />

          {/* Brand */}
          <div className="flex items-center gap-2.5 px-4 pb-5">
            <Tooltip content="点击切换 Logo 配色（粉底白色 / 白底粉色）" side="right">
              <div>
                <BrandLogo
                  variant={logoVariant}
                  onClick={() =>
                    setLogoVariant((v) => (v === 'white-pink' ? 'pink-white' : 'white-pink'))
                  }
                />
              </div>
            </Tooltip>
            <div className="min-w-0">
              <h1 className="text-[15px] font-bold tracking-tight text-[var(--bm-text-primary)] leading-tight">
                BiliMusic
              </h1>
              <p className="text-[11px] text-[var(--bm-text-muted)] leading-tight mt-0.5">
                B站音频播放器
              </p>
            </div>
          </div>

          {/* Primary Navigation */}
          <div className="flex-1 overflow-y-auto px-3 space-y-5">
            <nav className="space-y-0.5">
              <p className="px-2.5 pb-1.5 text-[11px] font-semibold tracking-wide text-[var(--bm-text-muted)]">
                发现与导入
              </p>
              <SidebarNavButton
                active={view.type === 'search'}
                icon={<Search className="h-4 w-4" strokeWidth={1.9} />}
                label="站内搜索"
                onClick={() => setView({ type: 'search' })}
              />
              <SidebarNavButton
                active={view.type === 'import'}
                icon={<Link2 className="h-4 w-4" strokeWidth={1.9} />}
                label="BV / 链接解析"
                onClick={() => setView({ type: 'import' })}
              />
              <SidebarNavButton
                active={view.type === 'favorites'}
                icon={<FolderHeart className="h-4 w-4" strokeWidth={1.9} />}
                label="B站收藏夹"
                badge={!user ? <Badge variant="neutral">需登录</Badge> : undefined}
                onClick={() => setView({ type: 'favorites' })}
              />
              <SidebarNavButton
                active={view.type === 'artists' || view.type === 'artist'}
                icon={<Star className="h-4 w-4" strokeWidth={1.9} />}
                label="音乐 UP 主"
                badge={
                  favoriteArtists.length > 0 ? (
                    <span className="text-[11px] tabular-nums opacity-65">
                      {favoriteArtists.length}
                    </span>
                  ) : undefined
                }
                onClick={() => setView({ type: 'artists' })}
              />
              <SidebarNavButton
                active={view.type === 'history'}
                icon={<Clock className="h-4 w-4" strokeWidth={1.9} />}
                label="最近播放"
                badge={
                  playHistory.length > 0 ? (
                    <span className="text-[11px] tabular-nums opacity-65">
                      {playHistory.length}
                    </span>
                  ) : undefined
                }
                onClick={() => setView({ type: 'history' })}
              />
            </nav>

            {/* Local SQLite Playlists */}
            <nav className="space-y-0.5">
              <div className="flex items-center justify-between px-2.5 pb-1">
                <p className="text-[11px] font-semibold tracking-wide text-[var(--bm-text-muted)]">
                  本地歌单
                </p>
                <Tooltip content="新建本地歌单">
                  <IconButton size="sm" onClick={() => setCreatePlaylistOpen(true)}>
                    <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                  </IconButton>
                </Tooltip>
              </div>

              {playlists.length === 0 ? (
                <button
                  type="button"
                  onClick={() => setCreatePlaylistOpen(true)}
                  className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs text-[var(--bm-text-muted)] transition-colors hover:bg-[var(--bm-bg-hover)] hover:text-[var(--bm-text-primary)] cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5 shrink-0" />
                  <span>暂无歌单，点击新建</span>
                </button>
              ) : (
                playlists.map((pl) => (
                  <SidebarNavButton
                    key={pl.id}
                    active={view.type === 'playlist' && view.playlistId === pl.id}
                    icon={
                      pl.id === 'favorites' ? (
                        <Heart className="h-4 w-4" strokeWidth={1.9} />
                      ) : (
                        <ListMusic className="h-4 w-4" strokeWidth={1.9} />
                      )
                    }
                    label={pl.name}
                    badge={
                      <span className="text-[11px] tabular-nums opacity-65">
                        {pl.tracks.length}
                      </span>
                    }
                    onClick={() => setView({ type: 'playlist', playlistId: pl.id })}
                  />
                ))
              )}
            </nav>
          </div>

          {/* Footer: Settings + Account */}
          <div className="p-3 space-y-2 border-t border-[var(--bm-border)]/70">
            <SidebarNavButton
              active={view.type === 'settings'}
              icon={<Settings className="h-4 w-4" strokeWidth={1.9} />}
              label="设置"
              onClick={() => setView({ type: 'settings' })}
            />

            <div className="flex items-center gap-2.5 rounded-xl bg-[var(--bm-bg-elevated)] border border-[var(--bm-border)] px-3 py-2.5">
              <Avatar src={user?.face} alt={user?.uname} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold text-[var(--bm-text-primary)] leading-tight">
                  {user ? user.uname : '游客模式'}
                </p>
                <p className="mt-0.5 text-[11px] text-[var(--bm-text-muted)] leading-tight">
                  {user
                    ? user.vipStatus > 0
                      ? '大会员 · 高音质'
                      : '已登录 B站'
                    : '基础音质 · 免登录'}
                </p>
              </div>
              {user ? (
                <Tooltip content="退出登录并切回游客">
                  <IconButton size="sm" onClick={() => void logout()}>
                    <LogOut className="h-3.5 w-3.5" strokeWidth={1.9} />
                  </IconButton>
                </Tooltip>
              ) : (
                <Tooltip content="扫码登录 B站">
                  <IconButton size="sm" variant="soft" onClick={() => setLoginOpen(true)}>
                    <LogIn className="h-3.5 w-3.5" strokeWidth={1.9} />
                  </IconButton>
                </Tooltip>
              )}
            </div>
          </div>
        </aside>

        {/* Main Content */}
        <main className="flex flex-1 min-w-0 flex-col overflow-hidden bg-[var(--bm-bg-app)]">
          {/* Desktop Top Header (>= md) */}
          <header
            data-tauri-drag-region
            className="relative z-30 hidden md:flex h-16 shrink-0 items-center justify-between gap-4 border-b border-[var(--bm-border)] bg-[var(--bm-bg-header)] px-6 backdrop-blur-md"
          >
            <SearchBox
              value={queryInput}
              loading={searching}
              onChange={setQueryInput}
              onSearch={(kw) => void executeSearch(kw)}
              className="max-w-lg"
            />

            <div className="flex items-center gap-2 shrink-0">
              {!user && (
                <Button variant="soft" size="sm" onClick={() => setLoginOpen(true)}>
                  扫码登录
                </Button>
              )}
              <ThemeToggle />
              <WindowControls />
            </div>
          </header>

          {/* Mobile Clean Header (< md): Left User Avatar, Right Theme Toggle + Settings */}
          <header className="flex md:hidden shrink-0 items-center justify-between px-5 pb-2 pt-[max(12px,calc(env(safe-area-inset-top,0px)+8px))] bg-[var(--bm-bg-header)] backdrop-blur-xl">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => (user ? setView({ type: 'settings' }) : setLoginOpen(true))}
                aria-label={user ? `账号：${user.uname}` : '登录 B站账号'}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full cursor-pointer transition-transform active:scale-95"
              >
                <Avatar src={user?.face} alt={user?.uname} size="md" />
              </button>
              <span className="truncate text-[17px] font-bold tracking-tight text-[var(--bm-text-primary)]">
                {view.type === 'search' || view.type === 'import'
                  ? 'BiliMusic'
                  : view.type === 'favorites' ||
                      view.type === 'playlist' ||
                      view.type === 'history' ||
                      view.type === 'artists'
                    ? '我的曲库'
                    : view.type === 'artist'
                      ? view.name || 'UP 主主页'
                      : '设置'}
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <ThemeToggle />
              <IconButton
                size="md"
                active={view.type === 'settings'}
                aria-label="设置"
                onClick={() =>
                  setView((prev) => (prev.type === 'settings' ? { type: 'search' } : { type: 'settings' }))
                }
              >
                <Settings className="h-[18px] w-[18px]" strokeWidth={2} />
              </IconButton>
            </div>
          </header>

          {/* Mobile Inline Search Capsule (only on Discover: search / import) */}
          {(view.type === 'search' || view.type === 'import') && (
            <div className="relative z-30 flex md:hidden items-center px-5 pb-3 pt-1">
              <SearchBox
                value={queryInput}
                loading={searching}
                onChange={setQueryInput}
                onSearch={(kw) => void executeSearch(kw)}
                placeholder="搜歌名 / UP主，或粘贴 BV 号..."
                roundedButton
              />
            </div>
          )}

          {/* Mobile Library Segmented Switcher (Local Playlists | Recent | Artists | Bilibili Favorites) */}
          {(view.type === 'playlist' ||
            view.type === 'history' ||
            view.type === 'artists' ||
            view.type === 'favorites') && (
            <div className="flex md:hidden px-4 pb-2 pt-1">
              <div className="relative grid w-full grid-cols-4 rounded-full bg-[var(--bm-bg-subtle)] p-1 border border-[var(--bm-border)]">
                {/* Sliding active thumb */}
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-1 left-1 w-[calc((100%-8px)/4)] rounded-full bg-[var(--bm-bg-elevated)] shadow-sm transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
                  style={{
                    transform: `translateX(${
                      view.type === 'favorites'
                        ? 300
                        : view.type === 'artists'
                          ? 200
                          : view.type === 'history'
                            ? 100
                            : 0
                    }%)`,
                  }}
                />
                <button
                  type="button"
                  onClick={() => setView({ type: 'playlist', playlistId: defaultPlaylistId })}
                  className={`relative z-10 rounded-full py-1.5 text-[11px] font-semibold transition-colors duration-200 cursor-pointer ${
                    view.type === 'playlist'
                      ? 'text-[var(--bm-brand)]'
                      : 'text-[var(--bm-text-secondary)]'
                  }`}
                >
                  歌单
                </button>
                <button
                  type="button"
                  onClick={() => setView({ type: 'history' })}
                  className={`relative z-10 rounded-full py-1.5 text-[11px] font-semibold transition-colors duration-200 cursor-pointer ${
                    view.type === 'history'
                      ? 'text-[var(--bm-brand)]'
                      : 'text-[var(--bm-text-secondary)]'
                  }`}
                >
                  最近播放
                </button>
                <button
                  type="button"
                  onClick={() => setView({ type: 'artists' })}
                  className={`relative z-10 rounded-full py-1.5 text-[11px] font-semibold transition-colors duration-200 cursor-pointer ${
                    view.type === 'artists'
                      ? 'text-[var(--bm-brand)]'
                      : 'text-[var(--bm-text-secondary)]'
                  }`}
                >
                  UP 主
                </button>
                <button
                  type="button"
                  onClick={() => setView({ type: 'favorites' })}
                  className={`relative z-10 rounded-full py-1.5 text-[11px] font-semibold transition-colors duration-200 cursor-pointer ${
                    view.type === 'favorites'
                      ? 'text-[var(--bm-brand)]'
                      : 'text-[var(--bm-text-secondary)]'
                  }`}
                >
                  收藏夹
                </button>
              </div>
            </div>
          )}

          {/* Error Banner */}
          {(localError || error) && (
            <div className="mx-3.5 md:mx-6 mt-3 flex items-center justify-between gap-3 rounded-xl border border-[var(--bm-danger-border)] bg-[var(--bm-danger-soft)] px-4 py-2.5 text-xs text-[var(--bm-danger)]">
              <span className="min-w-0 truncate">{localError || error}</span>
              <div className="flex items-center gap-3 shrink-0">
                {!user && (localError || error || '').includes('频控') && (
                  <button
                    type="button"
                    onClick={() => setLoginOpen(true)}
                    className="font-semibold text-[var(--bm-brand)] underline cursor-pointer"
                  >
                    扫码登录
                  </button>
                )}
                <button
                  onClick={() => {
                    setLocalError(null);
                    clearError();
                  }}
                  className="font-medium underline cursor-pointer"
                >
                  关闭
                </button>
              </div>
            </div>
          )}

          {/* View Body (extra bottom padding on mobile so content scrolls cleanly past floating glass dock & mini player) */}
          <div className="flex-1 overflow-y-auto px-4 pt-3 md:px-6 md:py-6">
            <div
              key={view.type === 'playlist' ? `playlist_${view.playlistId}` : view.type}
              className="bm-view-enter min-h-full pb-[calc(112px+env(safe-area-inset-bottom,0px))] md:pb-6"
            >
            {/* 1. Search & Daily Music Recommendations View */}
            {view.type === 'search' &&
              (searching ? (
                <div className="space-y-3">
                  <div className="px-1 text-sm font-bold text-[var(--bm-text-primary)]">
                    正在搜索...
                  </div>
                  <TrackListSkeleton rows={8} />
                </div>
              ) : searchResults.length > 0 ? (
                <div
                  onTouchStart={handleSearchTouchStart}
                  onTouchMove={handleSearchTouchMove}
                  onTouchEnd={handleSearchTouchEnd}
                  onTouchCancel={handleSearchTouchEnd}
                  style={
                    searchSwipeX > 0 || searchSwiping
                      ? {
                          transform: `translate3d(${searchSwipeX}px, 0, 0)`,
                          opacity: Math.max(0.65, 1 - searchSwipeX / 360),
                          transition: searchSwiping
                            ? 'none'
                            : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease',
                        }
                      : undefined
                  }
                  className="space-y-3"
                >
                  <div className="flex items-center justify-between px-1">
                    <div className="flex items-center gap-2">
                      <h2 className="text-[15px] font-bold text-[var(--bm-text-primary)]">
                        搜索结果
                      </h2>
                      <span className="text-xs text-[var(--bm-text-muted)]">
                        {searchResults.length} 条
                      </span>
                    </div>
                    <Button variant="ghost" size="sm" onClick={exitSearchResults}>
                      返回每日推荐
                    </Button>
                  </div>

                  {/* Music Filter & Official Sort Bar (Zero Extra Requests) */}
                  <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                    <div className="flex items-center gap-1.5 overflow-x-auto">
                      {(
                        [
                          { id: 'totalrank', label: '智能综合' },
                          { id: 'click', label: '最多播放' },
                          { id: 'stow', label: '最多收藏' },
                          { id: 'pubdate', label: '最新发布' },
                        ] as const
                      ).map((opt) => {
                        const active = searchOrder === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => handleChangeSearchFilter({ order: opt.id })}
                            className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
                              active
                                ? 'bg-[var(--bm-brand)] text-white shadow-[var(--bm-shadow-brand)]'
                                : 'bg-[var(--bm-bg-subtle)] text-[var(--bm-text-secondary)] hover:bg-[var(--bm-bg-hover)]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        handleChangeSearchFilter({ musicOnly: !searchMusicOnly })
                      }
                      className={`shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
                        searchMusicOnly
                          ? 'border-[var(--bm-brand)] bg-[var(--bm-brand-soft)] text-[var(--bm-brand)]'
                          : 'border-[var(--bm-border)] bg-[var(--bm-bg-subtle)] text-[var(--bm-text-secondary)] hover:text-[var(--bm-text-primary)]'
                      }`}
                    >
                      {searchMusicOnly ? '✓ 仅音乐区' : '仅音乐区'}
                    </button>
                  </div>

                  <div className="hidden md:grid grid-cols-[40px_1fr_140px_64px] items-center gap-3 border-b border-[var(--bm-border)] px-3 pb-2 text-[11px] font-medium text-[var(--bm-text-muted)]">
                    <span className="text-center">#</span>
                    <span>标题</span>
                    <span>UP主</span>
                    <span className="text-right">时长</span>
                  </div>

                  <div className="space-y-0.5">
                    {searchResults.map((item, idx) => (
                      <TrackContextMenu key={item.bvid} bvid={item.bvid}>
                        <div
                          onClick={() => void playVideoByBvid(item.bvid)}
                          className="group flex md:grid md:grid-cols-[40px_1fr_140px_64px] items-center justify-between gap-3 rounded-xl px-2.5 md:px-3 py-2 transition-colors hover:bg-[var(--bm-bg-hover)] cursor-pointer"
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
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    if (item.authorMid) {
                                      e.stopPropagation();
                                      setView({
                                        type: 'artist',
                                        mid: item.authorMid,
                                        name: item.author,
                                      });
                                    }
                                  }}
                                  className="md:hidden font-medium text-[var(--bm-text-secondary)] active:text-[var(--bm-brand)] cursor-pointer"
                                >
                                  {item.author}
                                </button>
                                <span className="md:hidden"> · </span>
                                {formatPlayCount(item.playCount)} 播放 · {formatDuration(item.duration)}
                              </p>
                            </div>
                          </div>
                          <span
                            onClick={(e) => {
                              if (item.authorMid) {
                                e.stopPropagation();
                                setView({ type: 'artist', mid: item.authorMid, name: item.author });
                              }
                            }}
                            className="hidden md:block truncate text-xs text-[var(--bm-text-secondary)] hover:text-[var(--bm-brand)] hover:underline"
                          >
                            {item.author}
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
                              aria-label={favoritedBvids.has(item.bvid) ? '取消收藏' : '收藏到歌单'}
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleToggleFavoriteBvid(item.bvid);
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

                  {/* Pagination Footer (Desktop & Mobile) */}
                  <div className="flex justify-center pt-2 pb-1">
                    {hasMoreSearch ? (
                      <Button
                        variant="outline"
                        size="sm"
                        loading={loadingMoreSearch}
                        onClick={() => void loadMoreSearchResults()}
                        className="rounded-full px-6"
                      >
                        {loadingMoreSearch
                          ? '正在加载下一页...'
                          : `加载更多（第 ${searchPage + 1} 页）`}
                      </Button>
                    ) : (
                      <span className="text-xs text-[var(--bm-text-muted)]">
                        已加载全部搜索结果
                      </span>
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-5">
                  {/* Daily Music Recommendation Hero Banner */}
                  <div className="relative overflow-hidden rounded-2xl border border-[var(--bm-border)] bg-gradient-to-br from-[var(--bm-brand-soft)] via-[var(--bm-bg-elevated)] to-[var(--bm-bg-elevated)] p-4 sm:p-5">
                    <div className="flex items-center gap-4">
                      {/* Calendar Date Badge */}
                      <div className="flex h-16 w-16 shrink-0 flex-col items-center justify-center rounded-2xl bg-gradient-to-br from-[#ff85a8] to-[#fb7299] text-white shadow-[var(--bm-shadow-brand)]">
                        <span className="text-[10px] font-semibold uppercase tracking-wider opacity-90">
                          {new Date().getMonth() + 1}月
                        </span>
                        <span className="text-xl sm:text-2xl font-bold leading-none tabular-nums">
                          {new Date().getDate()}
                        </span>
                      </div>

                      <div className="min-w-0 flex-1">
                        <h2 className="text-[15px] sm:text-lg font-bold text-[var(--bm-text-primary)]">
                          {user ? '为你推荐' : '每日音乐推荐'}
                        </h2>
                        <p className="mt-0.5 truncate text-[11px] sm:text-xs text-[var(--bm-text-muted)]">
                          {user
                            ? '根据你最近常听与收藏偏好生成 · 每次刷新不重样'
                            : '精选 B站多分区新鲜音乐 · 每次刷新不重样'}
                        </p>
                        <div className="mt-2 sm:mt-3 flex items-center gap-2">
                          <Button
                            size="sm"
                            disabled={dailyTracks.length === 0}
                            icon={<Play className="h-3.5 w-3.5 fill-current translate-x-[1px]" />}
                            onClick={() => void addTracks(dailyTracks, true)}
                          >
                            播放全部
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            loading={loadingDaily}
                            icon={<RefreshCw className="h-3.5 w-3.5" />}
                            onClick={() => void loadDailyRecommendations((dailyPage % 5) + 1)}
                          >
                            换一批
                          </Button>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Daily Recommended Tracks List */}
                  {loadingDaily && dailyTracks.length === 0 ? (
                    <TrackListSkeleton rows={8} />
                  ) : dailyTracks.length > 0 ? (
                    <div className="space-y-0.5">
                      <div className="hidden md:grid grid-cols-[40px_1fr_140px_64px] items-center gap-3 border-b border-[var(--bm-border)] px-3 pb-2 text-[11px] font-medium text-[var(--bm-text-muted)]">
                        <span className="text-center">#</span>
                        <span>歌曲</span>
                        <span>UP主</span>
                        <span className="text-right">时长</span>
                      </div>

                      {dailyTracks.map((track, idx) => {
                        const active = currentTrack?.id === track.id;
                        return (
                          <TrackContextMenu key={track.id} track={track}>
                            <div
                              onClick={() => void addTracks([track], true)}
                              className={`group flex md:grid md:grid-cols-[40px_1fr_140px_64px] items-center justify-between gap-3 rounded-xl px-2.5 md:px-3 py-2 transition-all active:scale-[0.99] cursor-pointer ${
                                active
                                  ? 'bg-[var(--bm-brand-soft)] text-[var(--bm-brand)]'
                                  : 'hover:bg-[var(--bm-bg-hover)]'
                              }`}
                            >
                              <div className="hidden md:flex items-center justify-center text-xs tabular-nums text-[var(--bm-text-muted)]">
                                {active && isPlaying ? (
                                  <PlayingEqualizer />
                                ) : (
                                  <>
                                    <span className="group-hover:hidden">{idx + 1}</span>
                                    <Play className="hidden h-3.5 w-3.5 fill-current text-[var(--bm-brand)] group-hover:block translate-x-[1px]" />
                                  </>
                                )}
                              </div>

                              <div className="flex min-w-0 flex-1 items-center gap-3">
                                <CoverArt
                                  src={track.cover}
                                  alt={track.title}
                                  size="sm"
                                  playing={active && isPlaying}
                                />
                                <div className="min-w-0 flex-1">
                                  <p className="truncate text-[13px] font-medium">
                                    {track.title}
                                  </p>
                                  <p className="mt-0.5 truncate text-[11px] text-[var(--bm-text-muted)]">
                                    <span
                                      onClick={(e) => {
                                        if (track.authorMid) {
                                          e.stopPropagation();
                                          setView({
                                            type: 'artist',
                                            mid: track.authorMid,
                                            name: track.author,
                                          });
                                        }
                                      }}
                                      className="md:hidden hover:text-[var(--bm-brand)]"
                                    >
                                      {track.author}
                                    </span>
                                    {track.subtitle ? (
                                      <span>
                                        <span className="md:hidden"> · </span>
                                        {track.subtitle}
                                      </span>
                                    ) : null}
                                    <span className="md:hidden">
                                      {' '}
                                      · {formatDuration(track.duration)}
                                    </span>
                                  </p>
                                </div>
                              </div>

                              <span
                                onClick={(e) => {
                                  if (track.authorMid) {
                                    e.stopPropagation();
                                    setView({
                                      type: 'artist',
                                      mid: track.authorMid,
                                      name: track.author,
                                    });
                                  }
                                }}
                                className="hidden md:block truncate text-xs text-[var(--bm-text-secondary)] hover:text-[var(--bm-brand)] hover:underline"
                              >
                                {track.author}
                              </span>

                              <div className="flex items-center gap-1 md:justify-end shrink-0">
                                <span className="hidden md:inline text-xs tabular-nums text-[var(--bm-text-muted)]">
                                  {formatDuration(track.duration)}
                                </span>
                                <IconButton
                                  size="sm"
                                  active={favoritedTrackIds.has(track.id)}
                                  className={
                                    favoritedTrackIds.has(track.id)
                                      ? 'opacity-100'
                                      : 'md:opacity-0 md:group-hover:opacity-100 transition-opacity'
                                  }
                                  aria-label={
                                    favoritedTrackIds.has(track.id) ? '取消收藏' : '收藏到歌单'
                                  }
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void handleToggleFavoriteTrack(track);
                                  }}
                                >
                                  <Heart
                                    className={`h-4 w-4 ${
                                      favoritedTrackIds.has(track.id) ? 'fill-current' : ''
                                    }`}
                                    strokeWidth={1.85}
                                  />
                                </IconButton>
                              </div>
                            </div>
                          </TrackContextMenu>
                        );
                      })}
                    </div>
                  ) : (
                    <EmptyState
                      icon={<Search className="h-6 w-6" strokeWidth={1.8} />}
                      title="把哔哩哔哩音乐视频当作 MP3 听"
                      description="在顶部搜索框输入歌名、歌手或 UP 主搜索全站作品，或直接粘贴 BV 号秒播。"
                      action={
                        <Button
                          size="sm"
                          variant="soft"
                          onClick={() => void loadDailyRecommendations(1)}
                        >
                          重新加载每日推荐
                        </Button>
                      }
                    />
                  )}
                </div>
              ))}

            {/* 2. BV / URL Import View */}
            {view.type === 'import' &&
              (searching ? (
                <div className="space-y-5">
                  <DetailHeroSkeleton mediaShape="rounded" />
                  <TrackListSkeleton rows={6} />
                </div>
              ) : parsedVideo ? (
                <div className="space-y-5">
                  <div className="flex flex-col sm:flex-row gap-4 sm:gap-5 rounded-2xl border border-[var(--bm-border)] bg-gradient-to-r from-[var(--bm-brand-soft)]/55 to-transparent p-4 sm:p-5">
                    <CoverArt src={parsedVideo.cover} alt={parsedVideo.title} size="lg" />
                    <div className="flex min-w-0 flex-1 flex-col justify-between py-0.5">
                      <div>
                        <div className="flex items-center gap-2">
                          <Badge>{parsedVideo.bvid}</Badge>
                          <Badge variant="neutral">共 {parsedTracks.length} P</Badge>
                        </div>
                        <h2 className="mt-2 line-clamp-2 text-base sm:text-lg font-bold text-[var(--bm-text-primary)] leading-snug">
                          {parsedVideo.title}
                        </h2>
                        <p className="mt-1 text-xs text-[var(--bm-text-secondary)]">
                          UP主：{parsedVideo.author}
                        </p>
                      </div>

                      <div className="mt-4 flex items-center gap-2.5">
                        <Button
                          icon={<Play className="h-3.5 w-3.5 fill-current translate-x-[1px]" />}
                          onClick={() => void addTracks(parsedTracks, true)}
                        >
                          播放全部
                        </Button>
                        <Button
                          variant="outline"
                          icon={<Plus className="h-4 w-4" />}
                          onClick={() => void addTracks(parsedTracks, false)}
                        >
                          加入队列
                        </Button>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1">
                    {parsedTracks.map((track) => {
                      const active = currentTrack?.id === track.id;
                      return (
                        <TrackContextMenu key={track.id} track={track}>
                          <div
                            onClick={() => void addTracks([track], true)}
                            className={`group flex items-center justify-between gap-3 rounded-xl px-3 py-2.5 transition-colors cursor-pointer ${
                              active
                                ? 'bg-[var(--bm-brand-soft)] text-[var(--bm-brand)]'
                                : 'hover:bg-[var(--bm-bg-hover)]'
                            }`}
                          >
                            <div className="flex min-w-0 flex-1 items-center gap-3">
                              <div className="flex w-7 shrink-0 items-center justify-center text-xs tabular-nums text-[var(--bm-text-muted)]">
                                {active && isPlaying ? (
                                  <PlayingEqualizer />
                                ) : (
                                  <span>P{track.page}</span>
                                )}
                              </div>
                              <p className="truncate text-[13px] font-medium">{track.title}</p>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="text-xs tabular-nums text-[var(--bm-text-muted)]">
                                {formatDuration(track.duration)}
                              </span>
                              <IconButton
                                size="sm"
                                className="md:hidden"
                                aria-label="收藏到歌单"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void addTrackToPlaylist(defaultPlaylistId, track);
                                }}
                              >
                                <Heart className="h-4 w-4" strokeWidth={1.85} />
                              </IconButton>
                            </div>
                          </div>
                        </TrackContextMenu>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="flex h-full items-center justify-center">
                  <EmptyState
                    icon={<Disc3 className="h-6 w-6" strokeWidth={1.8} />}
                    title="粘贴任意 B站视频链接或 BV 号"
                    description="支持自动展开多分P音乐合集，点击任意分P即可直接拉取 DASH 音频流播放。"
                  />
                </div>
              ))}

            {/* 3. Bilibili Favorites View */}
            {view.type === 'favorites' &&
              (!user ? (
                <div className="flex h-full items-center justify-center">
                  <EmptyState
                    icon={<FolderHeart className="h-6 w-6" strokeWidth={1.8} />}
                    title="登录 B站账号以同步个人收藏夹"
                    description="扫码登录后即可一键浏览你的全部 B站收藏夹，直接当歌单听或转存到本地歌单。"
                    action={<Button onClick={() => setLoginOpen(true)}>扫码登录哔哩哔哩</Button>}
                  />
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto pb-1">
                      {favFolders.map((folder) => {
                        const active = folder.id === activeFolderId;
                        return (
                          <button
                            key={folder.id}
                            onClick={() => setActiveFolderId(folder.id)}
                            className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium transition-all cursor-pointer ${
                              active
                                ? 'bg-[var(--bm-brand)] text-white shadow-[var(--bm-shadow-brand)]'
                                : 'bg-[var(--bm-bg-subtle)] text-[var(--bm-text-secondary)] hover:bg-[var(--bm-bg-hover)]'
                            }`}
                          >
                            {folder.title} ({folder.mediaCount})
                          </button>
                        );
                      })}
                    </div>
                    {favMedias.length > 0 && (
                      <Button
                        size="sm"
                        variant="soft"
                        loading={importingFavFolder}
                        icon={<Download className="h-3.5 w-3.5" />}
                        onClick={() => void handleImportFavFolderToLocal()}
                        className="shrink-0"
                      >
                        整夹导入
                      </Button>
                    )}
                  </div>

                  {loadingFavs ? (
                    <TrackListSkeleton rows={8} />
                  ) : favMedias.length === 0 ? (
                    <EmptyState
                      icon={<FolderHeart className="h-6 w-6" strokeWidth={1.8} />}
                      title="这个收藏夹里还没有视频"
                    />
                  ) : (
                    <div className="space-y-0.5">
                      {favMedias.map((m, idx) => (
                        <TrackContextMenu key={m.bvid} bvid={m.bvid}>
                          <div
                            onClick={() => void playVideoByBvid(m.bvid)}
                            className="group flex md:grid md:grid-cols-[40px_1fr_140px_64px] items-center justify-between gap-3 rounded-xl px-2.5 md:px-3 py-2 transition-colors hover:bg-[var(--bm-bg-hover)] cursor-pointer"
                          >
                            <div className="hidden md:flex items-center justify-center text-xs tabular-nums text-[var(--bm-text-muted)]">
                              <span className="group-hover:hidden">{idx + 1}</span>
                              <Play className="hidden h-3.5 w-3.5 fill-current text-[var(--bm-brand)] group-hover:block translate-x-[1px]" />
                            </div>
                            <div className="flex min-w-0 flex-1 items-center gap-3">
                              <CoverArt src={m.cover} alt={m.title} size="sm" />
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-[13px] font-medium text-[var(--bm-text-primary)]">
                                  {m.title}
                                </p>
                                <p className="mt-0.5 truncate text-[11px] text-[var(--bm-text-muted)]">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      if (m.authorMid) {
                                        e.stopPropagation();
                                        setView({ type: 'artist', mid: m.authorMid, name: m.author });
                                      }
                                    }}
                                    className="md:hidden font-medium text-[var(--bm-text-secondary)] active:text-[var(--bm-brand)] cursor-pointer"
                                  >
                                    {m.author}
                                  </button>
                                  <span className="md:hidden"> · </span>
                                  {formatDuration(m.duration)}
                                  {m.pageCount > 1 ? ` · 共 ${m.pageCount} P` : ''}
                                </p>
                              </div>
                            </div>
                            <span
                              onClick={(e) => {
                                if (m.authorMid) {
                                  e.stopPropagation();
                                  setView({ type: 'artist', mid: m.authorMid, name: m.author });
                                }
                              }}
                              className="hidden md:block truncate text-xs text-[var(--bm-text-secondary)] hover:text-[var(--bm-brand)] hover:underline"
                            >
                              {m.author}
                            </span>
                            <div className="flex items-center gap-1 md:justify-end shrink-0">
                              <span className="hidden md:inline text-xs tabular-nums text-[var(--bm-text-muted)]">
                                {formatDuration(m.duration)}
                              </span>
                              <IconButton
                                size="sm"
                                active={favoritedBvids.has(m.bvid)}
                                className={
                                  favoritedBvids.has(m.bvid)
                                    ? 'opacity-100'
                                    : 'md:opacity-0 md:group-hover:opacity-100 transition-opacity'
                                }
                                aria-label={
                                  favoritedBvids.has(m.bvid) ? '取消收藏' : '收藏到本地歌单'
                                }
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleToggleFavoriteBvid(m.bvid);
                                }}
                              >
                                <Heart
                                  className={`h-4 w-4 ${
                                    favoritedBvids.has(m.bvid) ? 'fill-current' : ''
                                  }`}
                                  strokeWidth={1.85}
                                />
                              </IconButton>
                            </div>
                          </div>
                        </TrackContextMenu>
                      ))}
                    </div>
                  )}
                </div>
              ))}

            {/* 4. Local SQLite Playlist View */}
            {view.type === 'playlist' &&
              (!activePlaylist ? (
                <div className="flex min-h-[50vh] items-center justify-center">
                  <EmptyState
                    icon={<ListMusic className="h-6 w-6" strokeWidth={1.8} />}
                    title="还没有本地歌单"
                    description="新建一个本地歌单，或在每日推荐、搜索结果中收藏喜欢的音乐。"
                    action={
                      <Button
                        icon={<Plus className="h-4 w-4" />}
                        onClick={() => setCreatePlaylistOpen(true)}
                      >
                        新建本地歌单
                      </Button>
                    }
                  />
                </div>
              ) : (
                <div className="space-y-5">
                {/* Mobile Playlist Selector Pills */}
                <div className="flex md:hidden items-center gap-2 overflow-x-auto pb-1">
                  {playlists.map((pl) => {
                    const active = pl.id === activePlaylist.id;
                    return (
                      <button
                        key={pl.id}
                        onClick={() => setView({ type: 'playlist', playlistId: pl.id })}
                        className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium transition-all cursor-pointer ${
                          active
                            ? 'bg-[var(--bm-brand)] text-white shadow-[var(--bm-shadow-brand)]'
                            : 'bg-[var(--bm-bg-subtle)] text-[var(--bm-text-secondary)]'
                        }`}
                      >
                        {pl.name} ({pl.tracks.length})
                      </button>
                    );
                  })}
                  <Button
                    variant="soft"
                    size="sm"
                    icon={<Plus className="h-3.5 w-3.5" />}
                    onClick={() => setCreatePlaylistOpen(true)}
                  >
                    新建
                  </Button>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl border border-[var(--bm-border)] bg-gradient-to-r from-[var(--bm-brand-soft)]/55 to-transparent p-4 sm:p-5">
                  <div className="flex items-center gap-4 sm:gap-5 min-w-0">
                    <CoverArt
                      src={activePlaylist.cover}
                      alt={activePlaylist.name}
                      size="md"
                      className="sm:h-36 sm:w-36 sm:rounded-2xl"
                    />
                    <div className="min-w-0">
                      <Badge>本地歌单</Badge>
                      <h2 className="mt-1.5 truncate text-lg sm:text-xl font-bold text-[var(--bm-text-primary)]">
                        {activePlaylist.name}
                      </h2>
                      <p className="mt-0.5 text-xs text-[var(--bm-text-muted)]">
                        共 {activePlaylist.tracks.length} 首
                      </p>
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <Button
                          size="sm"
                          disabled={activePlaylist.tracks.length === 0}
                          icon={<Play className="h-3.5 w-3.5 fill-current translate-x-[1px]" />}
                          onClick={() => void addTracks(activePlaylist.tracks, true)}
                        >
                          播放全部
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          icon={<Pencil className="h-3.5 w-3.5" />}
                          onClick={() => {
                            setRenameInput(activePlaylist.name);
                            setRenameModalOpen(true);
                          }}
                        >
                          重命名
                        </Button>
                        {activePlaylist.id !== 'favorites' && (
                          <Button
                            variant="ghost"
                            size="sm"
                            icon={<Trash2 className="h-3.5 w-3.5" />}
                            onClick={() => {
                              void deletePlaylist(activePlaylist.id);
                              setView({ type: 'search' });
                            }}
                          >
                            删除
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {activePlaylist.tracks.length > 0 && (
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--bm-text-muted)]" />
                    <input
                      type="text"
                      value={playlistFilter}
                      onChange={(e) => setPlaylistFilter(e.target.value)}
                      placeholder="在当前歌单内筛选歌名或 UP 主..."
                      className="h-9 w-full rounded-xl border border-[var(--bm-border)] bg-[var(--bm-bg-elevated)] pl-8 pr-8 text-xs text-[var(--bm-text-primary)] placeholder:text-[var(--bm-text-muted)] focus:border-[var(--bm-brand)] focus:outline-none"
                    />
                    {playlistFilter && (
                      <button
                        type="button"
                        onClick={() => setPlaylistFilter('')}
                        aria-label="清除筛选"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--bm-text-muted)] hover:text-[var(--bm-text-primary)] cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                )}

                {activePlaylist.tracks.length === 0 ? (
                  <EmptyState
                    icon={<Music2 className="h-6 w-6" strokeWidth={1.8} />}
                    title="歌单还是空的"
                    description="在搜索结果、B站收藏夹或链接解析列表里收藏喜欢的曲目到这里吧。"
                    action={
                      <Button
                        variant="soft"
                        size="sm"
                        onClick={() => setView({ type: 'search' })}
                      >
                        去发现好音乐
                      </Button>
                    }
                  />
                ) : (
                  <div className="space-y-0.5">
                    {activePlaylist.tracks
                      .filter((track) => {
                        const kw = playlistFilter.trim().toLowerCase();
                        if (!kw) return true;
                        return (
                          track.title.toLowerCase().includes(kw) ||
                          track.author.toLowerCase().includes(kw)
                        );
                      })
                      .map((track, idx) => {
                      const active = currentTrack?.id === track.id;
                      return (
                        <TrackContextMenu
                          key={track.id}
                          track={track}
                          playlistId={activePlaylist.id}
                        >
                          <div
                            onClick={() => void addTracks([track], true)}
                            className={`group flex md:grid md:grid-cols-[40px_1fr_140px_64px] items-center justify-between gap-3 rounded-xl px-2.5 md:px-3 py-2 transition-colors cursor-pointer ${
                              active
                                ? 'bg-[var(--bm-brand-soft)] text-[var(--bm-brand)]'
                                : 'hover:bg-[var(--bm-bg-hover)]'
                            }`}
                          >
                            <div className="hidden md:flex items-center justify-center text-xs tabular-nums text-[var(--bm-text-muted)]">
                              {active && isPlaying ? (
                                <PlayingEqualizer />
                              ) : (
                                <>
                                  <span className="group-hover:hidden">{idx + 1}</span>
                                  <Play className="hidden h-3.5 w-3.5 fill-current text-[var(--bm-brand)] group-hover:block translate-x-[1px]" />
                                </>
                              )}
                            </div>
                            <div className="flex min-w-0 flex-1 items-center gap-3">
                              <CoverArt src={track.cover} alt={track.title} size="sm" />
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-[13px] font-medium">{track.title}</p>
                                <p className="md:hidden truncate text-[11px] text-[var(--bm-text-muted)]">
                                  {track.author}
                                </p>
                              </div>
                            </div>
                            <span className="hidden md:block truncate text-xs text-[var(--bm-text-secondary)]">
                              {track.author}
                            </span>
                            <span className="shrink-0 text-right text-xs tabular-nums text-[var(--bm-text-muted)]">
                              {formatDuration(track.duration)}
                            </span>
                          </div>
                        </TrackContextMenu>
                      );
                    })}
                  </div>
                )}
              </div>
              ))}

            {/* 4.5 Local Play History View */}
            {view.type === 'history' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base sm:text-lg font-bold text-[var(--bm-text-primary)]">
                      最近播放
                    </h2>
                    <p className="text-xs text-[var(--bm-text-muted)]">
                      本地记录最近听过的 {playHistory.length} 首曲目 · 仅存于本机
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      disabled={playHistory.length === 0}
                      icon={<Play className="h-3.5 w-3.5 fill-current translate-x-[1px]" />}
                      onClick={() => void addTracks(playHistory, true)}
                    >
                      播放全部
                    </Button>
                    {playHistory.length > 0 && (
                      <Button
                        variant="ghost"
                        size="sm"
                        icon={<Trash2 className="h-3.5 w-3.5" />}
                        onClick={() => void clearPlayHistory()}
                      >
                        清空
                      </Button>
                    )}
                  </div>
                </div>

                {playHistory.length === 0 ? (
                  <EmptyState
                    icon={<Clock className="h-6 w-6" strokeWidth={1.8} />}
                    title="还没有播放记录"
                    description="播放过的歌曲会自动保存在本地，方便随时续听。"
                    action={
                      <Button variant="soft" size="sm" onClick={() => setView({ type: 'search' })}>
                        去发现好音乐
                      </Button>
                    }
                  />
                ) : (
                  <div className="space-y-0.5">
                    {playHistory.map((item, idx) => {
                      const active = currentTrack?.id === item.id;
                      return (
                        <TrackContextMenu key={item.id} track={item}>
                          <div
                            onClick={() => void addTracks([item], true)}
                            className={`group flex md:grid md:grid-cols-[40px_1fr_140px_96px] items-center justify-between gap-3 rounded-xl px-2.5 md:px-3 py-2 transition-colors cursor-pointer ${
                              active
                                ? 'bg-[var(--bm-brand-soft)] text-[var(--bm-brand)]'
                                : 'hover:bg-[var(--bm-bg-hover)]'
                            }`}
                          >
                            <div className="hidden md:flex items-center justify-center text-xs tabular-nums text-[var(--bm-text-muted)]">
                              {active && isPlaying ? (
                                <PlayingEqualizer />
                              ) : (
                                <>
                                  <span className="group-hover:hidden">{idx + 1}</span>
                                  <Play className="hidden h-3.5 w-3.5 fill-current text-[var(--bm-brand)] group-hover:block translate-x-[1px]" />
                                </>
                              )}
                            </div>
                            <div className="flex min-w-0 flex-1 items-center gap-3">
                              <CoverArt src={item.cover} alt={item.title} size="sm" />
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-[13px] font-medium">{item.title}</p>
                                <p className="mt-0.5 truncate text-[11px] text-[var(--bm-text-muted)]">
                                  {item.authorMid ? (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        if (item.authorMid) {
                                          setView({
                                            type: 'artist',
                                            mid: item.authorMid,
                                            name: item.author,
                                          });
                                        }
                                      }}
                                      className="md:hidden font-medium text-[var(--bm-text-secondary)] active:text-[var(--bm-brand)] cursor-pointer"
                                    >
                                      {item.author}
                                    </button>
                                  ) : (
                                    <span className="md:hidden">{item.author}</span>
                                  )}
                                  <span className="md:hidden"> · </span>
                                  听过 {item.playCount} 次 · {formatDuration(item.duration)}
                                </p>
                              </div>
                            </div>
                            <span
                              onClick={(e) => {
                                if (item.authorMid) {
                                  e.stopPropagation();
                                  setView({
                                    type: 'artist',
                                    mid: item.authorMid,
                                    name: item.author,
                                  });
                                }
                              }}
                              className={`hidden md:block truncate text-xs text-[var(--bm-text-secondary)] ${
                                item.authorMid ? 'hover:text-[var(--bm-brand)] hover:underline' : ''
                              }`}
                            >
                              {item.author}
                            </span>
                            <div className="flex items-center justify-end gap-1 shrink-0">
                              <span className="hidden md:inline text-xs tabular-nums text-[var(--bm-text-muted)]">
                                {formatDuration(item.duration)}
                              </span>
                              <IconButton
                                size="sm"
                                aria-label="从历史记录移除"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void removePlayHistoryItem(item.id);
                                }}
                              >
                                <X className="h-3.5 w-3.5" />
                              </IconButton>
                            </div>
                          </div>
                        </TrackContextMenu>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* 5. Favorite Music Artists View */}
            {view.type === 'artists' &&
              (favoriteArtists.length === 0 ? (
                <EmptyState
                  icon={<Star className="h-6 w-6" strokeWidth={1.8} />}
                  title="还没有收藏的音乐 UP 主"
                  description="在每日推荐或搜索结果中点击任意 UP 主的名字进入主页，即可一键本地收藏，随时听 TA 的全部作品。"
                />
              ) : (
                <div className="space-y-2">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {favoriteArtists.map((artist) => (
                      <div
                        key={artist.mid}
                        onClick={() =>
                          setView({ type: 'artist', mid: artist.mid, name: artist.name })
                        }
                        className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--bm-border)] bg-[var(--bm-bg-elevated)] p-3.5 transition-all hover:border-[var(--bm-brand)]/50 hover:bg-[var(--bm-bg-hover)] cursor-pointer"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <Avatar src={artist.face} alt={artist.name} size="lg" />
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-[var(--bm-text-primary)]">
                              {artist.name}
                            </p>
                            <p className="mt-0.5 truncate text-xs text-[var(--bm-text-muted)]">
                              {artist.sign || `UID ${artist.mid}`}
                            </p>
                          </div>
                        </div>
                        <IconButton
                          size="sm"
                          active
                          aria-label="取消收藏 UP 主"
                          onClick={(e) => {
                            e.stopPropagation();
                            void toggleFavoriteArtist(artist);
                          }}
                        >
                          <Star className="h-4 w-4 fill-current" />
                        </IconButton>
                      </div>
                    ))}
                  </div>
                </div>
              ))}

            {/* 6. Artist Profile & Videos View */}
            {view.type === 'artist' && (
              <ArtistView
                mid={view.mid}
                initialName={view.name}
                onBack={() => setView({ type: 'artists' })}
              />
            )}

            {/* 7. Settings View */}
            {view.type === 'settings' && (
              <SettingsView
                logoVariant={logoVariant}
                onChangeLogoVariant={setLogoVariant}
                onOpenLogin={() => setLoginOpen(true)}
                versionInfo={versionInfo}
                availableUpdate={availableUpdate}
                onUpdateChecked={(res) => setAvailableUpdate(res)}
                onOpenUpdateModal={() => setUpdateModalOpen(true)}
              />
            )}
            </div>
          </div>
        </main>
      </div>

      {/* Bottom Player Bar (or full-bleed draggable Mini Floating Player when miniMode is active) */}
      <PlayerBar
        miniMode={miniMode}
        onToggleMiniMode={isDesktopTauri() ? () => void handleToggleMiniMode() : undefined}
        onOpenArtist={(mid, name) => setView({ type: 'artist', mid, name })}
      />

      {/* Mobile Curved-Notch Floating Island Dock: Unified Glass Bar with Concave Center Cradle + Centered Spinning Disc */}
      {!miniMode && (
        <div className="pointer-events-none fixed inset-x-0 bottom-[max(16px,calc(env(safe-area-inset-bottom,0px)+10px))] z-30 flex justify-center px-4 md:hidden">
          <nav
            aria-label="Primary Mobile Navigation"
            className="pointer-events-auto relative h-[56px] w-[296px] select-none"
          >
            {/* Unified Curved-Notch Glass Background + Crisp 1px Border SVG */}
            <svg
              viewBox="0 0 296 56"
              fill="none"
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 h-full w-full overflow-visible drop-shadow-[0_10px_28px_rgba(0,0,0,0.16)]"
            >
              <defs>
                <clipPath id="bm-notch-dock-clip">
                  <path d="M 28 0 L 103.7 0 A 10 10 0 0 1 113.56 8.22 A 35 35 0 0 0 182.44 8.22 A 10 10 0 0 1 192.3 0 L 268 0 A 28 28 0 0 1 268 56 L 28 56 A 28 28 0 0 1 28 0 Z" />
                </clipPath>
              </defs>
              <path
                d="M 28 0.5 L 103.7 0.5 A 9.5 9.5 0 0 1 113.1 8.3 A 35.5 35.5 0 0 0 182.9 8.3 A 9.5 9.5 0 0 1 192.3 0.5 L 268 0.5 A 27.5 27.5 0 0 1 268 55.5 L 28 55.5 A 27.5 27.5 0 0 1 28 0.5 Z"
                fill="var(--bm-bg-glass)"
                stroke="var(--bm-glass-border)"
                strokeWidth="1"
              />
            </svg>

            {/* Real Frosted Backdrop + Jelly Pink Blob Clipped Precisely to the Concave-Notch Silhouette */}
            <div
              aria-hidden="true"
              style={{ clipPath: 'url(#bm-notch-dock-clip)' }}
              className="pointer-events-none absolute inset-0 backdrop-blur-2xl"
            >
              {/* Sliding Pink Jelly Blob that squeezes underneath the center vinyl notch */}
              <div
                className={`absolute left-2 top-2 h-10 w-[98px] transition-all duration-[460ms] ease-[cubic-bezier(0.32,1.26,0.58,1)] ${
                  mobileDockTab === 'none' ? 'opacity-0 scale-75' : 'opacity-100 scale-100'
                }`}
                style={{
                  transform: `translate3d(${mobileDockTab === 'library' ? 182 : 0}px, 0, 0)`,
                  willChange: 'transform',
                }}
              >
                <div
                  key={tabJellyKey}
                  className={`h-full w-full rounded-full bg-[var(--bm-brand)] shadow-[var(--bm-shadow-brand)] ${
                    tabJellyKey > 0 ? 'bm-tab-jelly-squeeze' : ''
                  }`}
                />
              </div>
            </div>

            {/* Left & Right Nav Tabs Inside the Unified Bar */}
            <div className="relative z-10 grid h-full w-full grid-cols-[1fr_84px_1fr] items-center px-2">
              <FloatingTabPill
                active={view.type === 'search' || view.type === 'import'}
                icon={<Search className="h-[17px] w-[17px]" strokeWidth={2.1} />}
                label="发现"
                onClick={() => setView({ type: 'search' })}
              />
              <div aria-hidden="true" />
              <FloatingTabPill
                active={
                  view.type === 'playlist' ||
                  view.type === 'history' ||
                  view.type === 'favorites' ||
                  view.type === 'artists' ||
                  view.type === 'artist'
                }
                icon={<Heart className="h-[17px] w-[17px]" strokeWidth={2.1} />}
                label="曲库"
                onClick={() => setView({ type: 'playlist', playlistId: defaultPlaylistId })}
              />
            </div>

            {/* Centered Spinning Vinyl Disc Cradled Concentrically Above the Notch (center at y=2px, r=29px -> top=-27px) */}
            <div className="pointer-events-none absolute left-1/2 -top-[27px] z-20 -translate-x-1/2">
              <MobileDiscDock onHint={showToast} />
            </div>
          </nav>
        </div>
      )}

      {/* Silent Hot-Update Ready Banner (non-blocking; applies automatically on next launch) */}
      {readyHotUpdateVersion && !toastMessage && (
        <div className="pointer-events-none fixed inset-x-0 bottom-[calc(94px+env(safe-area-inset-bottom,0px))] md:bottom-24 z-50 flex justify-center px-4">
          <div className="pointer-events-auto flex items-center gap-2.5 rounded-full border border-[var(--bm-brand)]/35 bg-[var(--bm-bg-elevated)]/95 pl-3.5 pr-2 py-1.5 text-xs font-medium text-[var(--bm-text-primary)] shadow-[var(--bm-shadow-float)] backdrop-blur-xl">
            <span className="truncate">
              新版 v{readyHotUpdateVersion} 已就绪，下次启动生效
            </span>
            <button
              type="button"
              onClick={() => void biliApi.applyWebUpdate().catch(() => {})}
              className="shrink-0 rounded-full bg-[var(--bm-brand)] px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer active:scale-95"
            >
              立即刷新
            </button>
            <button
              type="button"
              aria-label="关闭提示"
              onClick={() => setReadyHotUpdateVersion(null)}
              className="shrink-0 rounded-full p-1 text-[var(--bm-text-muted)] hover:text-[var(--bm-text-primary)] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Lightweight Toast Feedback */}
      {toastMessage && (
        <div className="pointer-events-none fixed inset-x-0 bottom-[calc(94px+env(safe-area-inset-bottom,0px))] md:bottom-24 z-50 flex justify-center px-4">
          <div className="rounded-full border border-[var(--bm-border)] bg-[var(--bm-bg-elevated)]/95 px-4 py-2 text-xs font-medium text-[var(--bm-text-primary)] shadow-[var(--bm-shadow-float)] backdrop-blur-xl">
            {toastMessage}
          </div>
        </div>
      )}

      {/* Right Queue Drawer */}
      <QueueSheet />

      {/* Modals */}
      <LoginModal open={loginOpen} onClose={() => setLoginOpen(false)} />
      <CreatePlaylistModal
        open={createPlaylistOpen}
        onClose={() => setCreatePlaylistOpen(false)}
        onCreated={(playlistId) => setView({ type: 'playlist', playlistId })}
      />
      <Modal
        open={renameModalOpen}
        onClose={() => setRenameModalOpen(false)}
        title="重命名歌单"
        className="max-w-xs"
      >
        <div className="space-y-4">
          <input
            type="text"
            value={renameInput}
            onChange={(e) => setRenameInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && activePlaylist && renameInput.trim()) {
                void renamePlaylist(activePlaylist.id, renameInput.trim());
                setRenameModalOpen(false);
                showToast('歌单已重命名');
              }
            }}
            placeholder="输入新的歌单名称"
            className="h-10 w-full rounded-xl border border-[var(--bm-border)] bg-[var(--bm-bg-subtle)] px-3 text-sm text-[var(--bm-text-primary)] focus:border-[var(--bm-brand)] focus:outline-none"
          />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setRenameModalOpen(false)}>
              取消
            </Button>
            <Button
              size="sm"
              disabled={!renameInput.trim() || !activePlaylist}
              onClick={() => {
                if (!activePlaylist || !renameInput.trim()) return;
                void renamePlaylist(activePlaylist.id, renameInput.trim());
                setRenameModalOpen(false);
                showToast('歌单已重命名');
              }}
            >
              保存
            </Button>
          </div>
        </div>
      </Modal>
      <UpdateModal
        open={updateModalOpen}
        onClose={() => setUpdateModalOpen(false)}
        onSkipVersion={(ver) => {
          void biliApi.setSetting('ignored_update_version', ver).catch(() => {});
        }}
        update={availableUpdate}
        platform={versionInfo?.platform ?? (isMacDesktop() ? 'macos' : 'unknown')}
      />
    </div>
  );
}

function SidebarNavButton({
  active,
  icon,
  label,
  badge,
  onClick,
}: {
  active: boolean;
  icon: React.ReactNode;
  label: string;
  badge?: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={`relative flex h-9 w-full items-center justify-between gap-2 rounded-xl px-3 text-[13px] font-medium transition-colors cursor-pointer ${
        active
          ? 'bg-[var(--bm-brand-soft)] text-[var(--bm-brand)]'
          : 'text-[var(--bm-text-secondary)] hover:bg-[var(--bm-bg-hover)] hover:text-[var(--bm-text-primary)]'
      }`}
    >
      {active && (
        <span className="absolute left-0 top-1/2 h-4 w-[3px] -translate-y-1/2 rounded-r-full bg-[var(--bm-brand)]" />
      )}
      <span className="flex min-w-0 items-center gap-2.5">
        <span className="inline-flex shrink-0 items-center justify-center">{icon}</span>
        <span className="truncate">{label}</span>
      </span>
      {badge && <span className="shrink-0">{badge}</span>}
    </button>
  );
}

function FloatingTabPill({
  active,
  icon,
  label,
  onClick,
}: {
  active: boolean;
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`relative z-10 flex h-10 items-center justify-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-colors duration-250 cursor-pointer active:scale-95 ${
        active
          ? 'text-white'
          : 'text-[var(--bm-text-secondary)] hover:text-[var(--bm-text-primary)]'
      }`}
    >
      <span
        className={`inline-flex shrink-0 items-center justify-center transition-transform duration-200 ${
          active ? 'scale-105' : 'scale-100'
        }`}
      >
        {icon}
      </span>
      <span>{label}</span>
    </button>
  );
}

export default App;
