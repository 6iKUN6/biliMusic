import { create } from 'zustand';
import {
  videoInfoToTracks,
  type Artist,
  type PlayHistoryItem,
  type Playlist,
  type PlayMode,
  type SkipSegment,
  type Track,
  type TrackTrim,
  type UserProfile,
} from '@bili-music/shared';
import { biliApi } from '../lib/tauri';

let latestPlayRequestSeq = 0;
let relatedDebounceTimer: number | null = null;
let persistStateTimer: number | null = null;
let lastKnownPositionSec = 0;
const relatedCache = new Map<string, Track[]>();

export type SleepTimerState =
  | null
  | { mode: 'duration'; endAt: number }
  | { mode: 'after_track' };

interface PersistedPlaybackState {
  queue: Track[];
  currentIndex: number;
  playMode: PlayMode;
  volume: number;
  playbackRate: number;
  positionSec: number;
}

function schedulePersistPlaybackState(snapshot: PersistedPlaybackState) {
  if (persistStateTimer !== null) {
    window.clearTimeout(persistStateTimer);
  }
  persistStateTimer = window.setTimeout(() => {
    persistStateTimer = null;
    const trimmedQueue = snapshot.queue.slice(0, 120);
    const boundedIndex =
      snapshot.currentIndex >= 0 && snapshot.currentIndex < trimmedQueue.length
        ? snapshot.currentIndex
        : trimmedQueue.length > 0
          ? 0
          : -1;
    const payload: PersistedPlaybackState = {
      ...snapshot,
      queue: trimmedQueue,
      currentIndex: boundedIndex,
    };
    void biliApi.setSetting('last_playback_state', JSON.stringify(payload)).catch(() => {});
  }, 600);
}

interface PlayerStore {
  // Queue & Playback
  queue: Track[];
  currentIndex: number;
  isPlaying: boolean;
  isLoadingStream: boolean;
  streamUrl: string | null;
  qualityLabel: string;
  playMode: PlayMode;
  volume: number;
  playbackRate: number;
  sleepTimer: SleepTimerState;
  savedPositionSec: number;
  playbackProgress: number;
  togglePlayNonce: number;
  error: string | null;
  queueSheetOpen: boolean;
  playerExpanded: boolean;

  // Bilibili Recommendations, Official Chapters & Custom Track Trim
  relatedTracks: Track[];
  loadingRelated: boolean;
  playedBvids: string[];
  skipSegments: SkipSegment[];
  currentTrim: TrackTrim | null;

  // Auth & Settings
  user: UserProfile | null;
  authChecked: boolean;
  syncBiliHistory: boolean;
  autoContinueBili: boolean;
  autoSkipIntroOutro: boolean;
  localAudioCache: boolean;

  // Local SQLite Playlists, Favorite Artists & Play History
  playlists: Playlist[];
  favoriteArtists: Artist[];
  playHistory: PlayHistoryItem[];

  // Actions
  bootstrap: () => Promise<void>;
  setUser: (user: UserProfile | null) => void;
  logout: () => Promise<void>;
  setSyncBiliHistory: (enabled: boolean) => Promise<void>;
  setAutoContinueBili: (enabled: boolean) => Promise<void>;
  setAutoSkipIntroOutro: (enabled: boolean) => Promise<void>;
  setLocalAudioCache: (enabled: boolean) => Promise<void>;
  setCurrentTrackTrim: (startSec: number | null, endSec: number | null) => Promise<void>;
  clearCurrentTrackTrim: () => Promise<void>;
  setQueueSheetOpen: (open: boolean) => void;
  setPlayerExpanded: (expanded: boolean) => void;
  refreshRelatedForCurrent: (force?: boolean) => Promise<void>;

  // Playlist actions
  loadPlaylists: () => Promise<void>;
  createPlaylist: (name: string, description?: string) => Promise<Playlist | null>;
  deletePlaylist: (playlistId: string) => Promise<void>;
  renamePlaylist: (playlistId: string, name: string) => Promise<void>;
  addTrackToPlaylist: (playlistId: string, track: Track) => Promise<void>;
  addTracksToPlaylist: (playlistId: string, tracks: Track[]) => Promise<void>;
  removeTrackFromPlaylist: (playlistId: string, trackId: string) => Promise<void>;

  // Favorite Artist actions
  toggleFavoriteArtist: (artist: Artist) => Promise<void>;
  syncFavoriteArtistProfile: (artist: Artist) => Promise<void>;

  // Play History actions
  loadPlayHistory: () => Promise<void>;
  removePlayHistoryItem: (trackId: string) => Promise<void>;
  clearPlayHistory: () => Promise<void>;

  // Queue & play actions
  addTracks: (
    tracks: Track[],
    playFirst?: boolean,
    options?: { preserveRelated?: boolean },
  ) => Promise<void>;
  playNext: (track: Track) => void;
  playVideoByBvid: (bvid: string) => Promise<void>;
  addVideoToPlaylistByBvid: (playlistId: string, bvid: string) => Promise<void>;
  playTrackAt: (index: number, options?: { preserveRelated?: boolean }) => Promise<void>;
  removeTrackAt: (index: number) => void;
  clearQueue: () => void;
  setIsPlaying: (playing: boolean) => void;
  togglePlayMode: () => void;
  setVolume: (v: number) => void;
  setPlaybackRate: (rate: number) => void;
  setSleepTimerMinutes: (minutes: number | null) => void;
  setSleepTimerAfterTrack: () => void;
  clearSleepTimer: () => void;
  persistPlaybackPosition: (sec: number) => void;
  consumeSavedPosition: () => number | null;
  setPlaybackProgress: (ratio: number) => void;
  requestTogglePlay: () => void;
  nextTrack: () => Promise<void>;
  prevTrack: () => Promise<void>;
  retryCurrentTrack: () => Promise<void>;
  setError: (error: string | null) => void;
  clearError: () => void;
}

export const usePlayerStore = create<PlayerStore>((set, get) => ({
  queue: [],
  currentIndex: -1,
  isPlaying: false,
  isLoadingStream: false,
  streamUrl: null,
  qualityLabel: '',
  playMode: 'list',
  volume: 0.85,
  playbackRate: 1,
  sleepTimer: null,
  savedPositionSec: 0,
  playbackProgress: 0,
  togglePlayNonce: 0,
  error: null,
  queueSheetOpen: false,
  playerExpanded: false,

  relatedTracks: [],
  loadingRelated: false,
  playedBvids: [],
  skipSegments: [],
  currentTrim: null,

  user: null,
  authChecked: false,
  syncBiliHistory: false,
  autoContinueBili: true,
  autoSkipIntroOutro: true,
  localAudioCache: true,

  playlists: [],
  favoriteArtists: [],
  playHistory: [],

  bootstrap: async () => {
    try {
      const [
        user,
        playlists,
        favoriteArtists,
        playHistory,
        syncSetting,
        autoContinueSetting,
        autoSkipSetting,
        localCacheSetting,
        lastPlaybackRaw,
      ] = await Promise.all([
        biliApi.getAuthUser().catch(() => null),
        biliApi.listPlaylists().catch(() => []),
        biliApi.listFavoriteArtists().catch(() => []),
        biliApi.listPlayHistory(100).catch(() => []),
        biliApi.getSetting('sync_bili_history').catch(() => null),
        biliApi.getSetting('auto_continue_bili').catch(() => null),
        biliApi.getSetting('auto_skip_intro_outro').catch(() => null),
        biliApi.getSetting('local_audio_cache').catch(() => null),
        biliApi.getSetting('last_playback_state').catch(() => null),
      ]);

      let restoredQueue: Track[] | undefined;
      let restoredIndex: number | undefined;
      let restoredMode: PlayMode | undefined;
      let restoredVolume: number | undefined;
      let restoredRate: number | undefined;
      let restoredPositionSec = 0;

      if (lastPlaybackRaw && get().queue.length === 0) {
        try {
          const parsed = JSON.parse(lastPlaybackRaw) as Partial<PersistedPlaybackState>;
          if (Array.isArray(parsed.queue) && parsed.queue.length > 0) {
            restoredQueue = parsed.queue.filter((t) => t && t.id && t.bvid);
            if (restoredQueue.length > 0) {
              const idx = typeof parsed.currentIndex === 'number' ? parsed.currentIndex : 0;
              restoredIndex = idx >= 0 && idx < restoredQueue.length ? idx : 0;
            }
          }
          if (
            parsed.playMode === 'list' ||
            parsed.playMode === 'single' ||
            parsed.playMode === 'shuffle'
          ) {
            restoredMode = parsed.playMode;
          }
          if (typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)) {
            restoredVolume = Math.min(1, Math.max(0, parsed.volume));
          }
          if (typeof parsed.playbackRate === 'number' && parsed.playbackRate >= 0.5 && parsed.playbackRate <= 2.5) {
            restoredRate = parsed.playbackRate;
          }
          if (typeof parsed.positionSec === 'number' && parsed.positionSec > 2) {
            restoredPositionSec = parsed.positionSec;
            lastKnownPositionSec = parsed.positionSec;
          }
        } catch {
          // Ignore malformed persisted playback state
        }
      }

      set((prev) => ({
        user,
        playlists,
        favoriteArtists,
        playHistory,
        syncBiliHistory: syncSetting === 'true',
        autoContinueBili: autoContinueSetting !== 'false',
        autoSkipIntroOutro: autoSkipSetting !== 'false',
        localAudioCache: localCacheSetting !== 'false',
        queue: prev.queue.length === 0 && restoredQueue ? restoredQueue : prev.queue,
        currentIndex:
          prev.queue.length === 0 && restoredIndex !== undefined ? restoredIndex : prev.currentIndex,
        playMode: restoredMode ?? prev.playMode,
        volume: restoredVolume ?? prev.volume,
        playbackRate: restoredRate ?? prev.playbackRate,
        savedPositionSec: prev.queue.length === 0 ? restoredPositionSec : prev.savedPositionSec,
        authChecked: true,
      }));
    } catch {
      set({ authChecked: true });
    }
  },

  setUser: (user) => set({ user }),

  logout: async () => {
    try {
      await biliApi.logoutAccount();
    } finally {
      set({ user: null });
    }
  },

  setSyncBiliHistory: async (enabled) => {
    set({ syncBiliHistory: enabled });
    try {
      await biliApi.setSetting('sync_bili_history', enabled ? 'true' : 'false');
    } catch {
      // ignore
    }
  },

  setAutoContinueBili: async (enabled) => {
    set({ autoContinueBili: enabled });
    try {
      await biliApi.setSetting('auto_continue_bili', enabled ? 'true' : 'false');
    } catch {
      // ignore
    }
  },

  setAutoSkipIntroOutro: async (enabled) => {
    set({ autoSkipIntroOutro: enabled });
    try {
      await biliApi.setSetting('auto_skip_intro_outro', enabled ? 'true' : 'false');
    } catch {
      // ignore
    }
  },

  setLocalAudioCache: async (enabled) => {
    set({ localAudioCache: enabled });
    try {
      await biliApi.setSetting('local_audio_cache', enabled ? 'true' : 'false');
    } catch {
      // ignore
    }
  },

  setCurrentTrackTrim: async (startSec, endSec) => {
    const { queue, currentIndex } = get();
    const track = currentIndex >= 0 ? queue[currentIndex] : null;
    if (!track) return;
    try {
      const saved = await biliApi.setTrackTrim(track.id, startSec, endSec);
      set({ currentTrim: saved });
    } catch {
      // ignore
    }
  },

  clearCurrentTrackTrim: async () => {
    const { queue, currentIndex } = get();
    const track = currentIndex >= 0 ? queue[currentIndex] : null;
    if (!track) return;
    try {
      await biliApi.clearTrackTrim(track.id);
      set({ currentTrim: null });
    } catch {
      // ignore
    }
  },

  setQueueSheetOpen: (queueSheetOpen) => set({ queueSheetOpen }),
  setPlayerExpanded: (playerExpanded) => set({ playerExpanded }),

  refreshRelatedForCurrent: async (force = false) => {
    const { queue, currentIndex } = get();
    const track = currentIndex >= 0 ? queue[currentIndex] : null;
    if (!track) {
      set({ relatedTracks: [], loadingRelated: false });
      return;
    }

    if (!force && relatedCache.has(track.bvid)) {
      set({ relatedTracks: relatedCache.get(track.bvid) ?? [], loadingRelated: false });
      return;
    }

    set({ loadingRelated: true });
    try {
      const items = await biliApi.getRelatedTracks(track.bvid);
      relatedCache.set(track.bvid, items);
      // Only commit if still on the same track
      const latest = get();
      if (latest.queue[latest.currentIndex]?.bvid === track.bvid) {
        set({ relatedTracks: items, loadingRelated: false });
      }
    } catch {
      set({ loadingRelated: false });
    }
  },

  loadPlaylists: async () => {
    try {
      const playlists = await biliApi.listPlaylists();
      set({ playlists });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  createPlaylist: async (name, description) => {
    try {
      const created = await biliApi.createPlaylist(name, description);
      await get().loadPlaylists();
      return created;
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
      return null;
    }
  },

  deletePlaylist: async (playlistId) => {
    try {
      await biliApi.deletePlaylist(playlistId);
      await get().loadPlaylists();
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  renamePlaylist: async (playlistId, name) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    try {
      await biliApi.renamePlaylist(playlistId, trimmed);
      await get().loadPlaylists();
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  addTrackToPlaylist: async (playlistId, track) => {
    try {
      await biliApi.addTrackToPlaylist(playlistId, track);
      await get().loadPlaylists();
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  addTracksToPlaylist: async (playlistId, tracks) => {
    if (tracks.length === 0) return;
    try {
      await biliApi.addTracksToPlaylist(playlistId, tracks);
      await get().loadPlaylists();
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  removeTrackFromPlaylist: async (playlistId, trackId) => {
    try {
      await biliApi.removeTrackFromPlaylist(playlistId, trackId);
      await get().loadPlaylists();
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  toggleFavoriteArtist: async (artist) => {
    const exists = get().favoriteArtists.some((a) => a.mid === artist.mid);
    try {
      if (exists) {
        await biliApi.removeFavoriteArtist(artist.mid);
      } else {
        await biliApi.saveFavoriteArtist(artist);
      }
      const next = await biliApi.listFavoriteArtists();
      set({ favoriteArtists: next });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  syncFavoriteArtistProfile: async (artist) => {
    const existing = get().favoriteArtists.find((a) => a.mid === artist.mid);
    if (!existing) return;
    if (existing.face === artist.face && existing.name === artist.name) return;
    try {
      await biliApi.saveFavoriteArtist(artist);
      const next = await biliApi.listFavoriteArtists();
      set({ favoriteArtists: next });
    } catch {
      // ignore
    }
  },

  loadPlayHistory: async () => {
    try {
      const playHistory = await biliApi.listPlayHistory(100);
      set({ playHistory });
    } catch {
      // Ignore history load errors
    }
  },

  removePlayHistoryItem: async (trackId) => {
    set((s) => ({
      playHistory: s.playHistory.filter((item) => item.id !== trackId),
    }));
    try {
      await biliApi.removePlayHistory(trackId);
    } catch {
      // Best-effort delete
    }
  },

  clearPlayHistory: async () => {
    set({ playHistory: [] });
    try {
      await biliApi.clearPlayHistory();
    } catch {
      // Best-effort clear
    }
  },

  addTracks: async (tracks, playFirst = false, options) => {
    if (tracks.length === 0) return;
    const { queue } = get();
    const existingIds = new Set(queue.map((t) => t.id));
    const uniqueNew = tracks.filter((t) => !existingIds.has(t.id));
    const nextQueue = [...queue, ...uniqueNew];

    set({ queue: nextQueue });

    if (playFirst) {
      const targetIdx = nextQueue.findIndex((t) => t.id === tracks[0].id);
      if (targetIdx >= 0) {
        await get().playTrackAt(targetIdx, options);
      }
    }
  },

  playNext: (track) => {
    const { queue, currentIndex } = get();
    const filtered = queue.filter((t) => t.id !== track.id);
    const insertIdx = currentIndex >= 0 ? Math.min(currentIndex + 1, filtered.length) : 0;
    filtered.splice(insertIdx, 0, track);

    let nextCurrentIndex = currentIndex;
    if (currentIndex >= 0) {
      const curId = queue[currentIndex]?.id;
      nextCurrentIndex = filtered.findIndex((t) => t.id === curId);
    }

    set({ queue: filtered, currentIndex: nextCurrentIndex });
  },

  playVideoByBvid: async (bvid) => {
    set({ isLoadingStream: true, error: null });
    try {
      const info = await biliApi.parseVideo(bvid);
      const tracks = videoInfoToTracks(info);
      await get().addTracks(tracks, true);
    } catch (err) {
      set({
        isLoadingStream: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  },

  addVideoToPlaylistByBvid: async (playlistId, bvid) => {
    try {
      const info = await biliApi.parseVideo(bvid);
      const tracks = videoInfoToTracks(info);
      for (const track of tracks) {
        await biliApi.addTrackToPlaylist(playlistId, track);
      }
      await get().loadPlaylists();
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  playTrackAt: async (index, options) => {
    const { queue, user, syncBiliHistory, playedBvids } = get();
    const track = queue[index];
    if (!track) return;

    const requestSeq = ++latestPlayRequestSeq;
    if (relatedDebounceTimer !== null) {
      window.clearTimeout(relatedDebounceTimer);
      relatedDebounceTimer = null;
    }

    const nextPlayed = playedBvids.includes(track.bvid)
      ? playedBvids
      : [...playedBvids.slice(-50), track.bvid];

    set({
      currentIndex: index,
      isLoadingStream: true,
      error: null,
      isPlaying: false,
      playedBvids: nextPlayed,
      skipSegments: [],
      currentTrim: null,
    });

    try {
      let resolvedTrack = track;
      if (!resolvedTrack.cid || resolvedTrack.cid <= 0) {
        const info = await biliApi.parseVideo(resolvedTrack.bvid);
        if (requestSeq !== latestPlayRequestSeq) {
          return;
        }
        const parsedTracks = videoInfoToTracks(info);
        if (parsedTracks.length > 0) {
          resolvedTrack = {
            ...resolvedTrack,
            aid: parsedTracks[0].aid ?? resolvedTrack.aid,
            cid: parsedTracks[0].cid,
            authorMid: parsedTracks[0].authorMid ?? resolvedTrack.authorMid,
            duration: parsedTracks[0].duration || resolvedTrack.duration,
          };
          set((s) => {
            const nextQueue = [...s.queue];
            if (nextQueue[index]?.id === track.id) {
              nextQueue[index] = resolvedTrack;
            }
            return { queue: nextQueue };
          });
        }
      }

      const meta = await biliApi.getAudioMeta(resolvedTrack.bvid, resolvedTrack.cid);
      if (requestSeq !== latestPlayRequestSeq) {
        return;
      }
      const separator = meta.streamUrl.includes('?') ? '&' : '?';
      set((state) => {
        const existing = state.playHistory.find((item) => item.id === resolvedTrack.id);
        const updatedItem: PlayHistoryItem = {
          ...resolvedTrack,
          playedAt: Date.now(),
          playCount: (existing?.playCount ?? 0) + 1,
        };
        const nextHistory = [
          updatedItem,
          ...state.playHistory.filter((item) => item.id !== resolvedTrack.id),
        ].slice(0, 100);
        return {
          streamUrl: `${meta.streamUrl}${separator}_t=${Date.now()}`,
          qualityLabel: meta.qualityLabel,
          isLoadingStream: false,
          isPlaying: true,
          playHistory: nextHistory,
        };
      });

      const snap = get();
      lastKnownPositionSec = snap.savedPositionSec > 0 ? snap.savedPositionSec : 0;
      schedulePersistPlaybackState({
        queue: snap.queue,
        currentIndex: index,
        playMode: snap.playMode,
        volume: snap.volume,
        playbackRate: snap.playbackRate,
        positionSec: lastKnownPositionSec,
      });

      void biliApi.recordPlayHistory(resolvedTrack).catch(() => {});

      if (user && syncBiliHistory && resolvedTrack.aid) {
        void biliApi.reportPlayHistory(resolvedTrack.aid, resolvedTrack.cid, 0).catch(() => {});
      }

      // Preload Bilibili related recommendations, official chapter segments, custom trim & next track URL
      const upcoming = get().queue[index + 1];
      if (upcoming) {
        void biliApi.prefetchAudio(upcoming.bvid, upcoming.cid).catch(() => {});
      }
      if (!options?.preserveRelated) {
        if (relatedCache.has(track.bvid)) {
          set({ relatedTracks: relatedCache.get(track.bvid) ?? [], loadingRelated: false });
        } else {
          relatedDebounceTimer = window.setTimeout(() => {
            relatedDebounceTimer = null;
            void get().refreshRelatedForCurrent(false);
          }, 400);
        }
      }
      void Promise.all([
        biliApi.getSkipSegments(track.bvid, track.cid).catch(() => []),
        biliApi.getTrackTrim(track.id).catch(() => null),
      ]).then(([segments, trim]) => {
        if (requestSeq !== latestPlayRequestSeq) return;
        const latest = get();
        if (latest.queue[latest.currentIndex]?.id === track.id) {
          set({ skipSegments: segments, currentTrim: trim });
        }
      });
    } catch (err) {
      if (requestSeq !== latestPlayRequestSeq) {
        return;
      }
      set({
        isLoadingStream: false,
        isPlaying: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  },

  removeTrackAt: (index) => {
    const { queue, currentIndex } = get();
    const nextQueue = queue.filter((_, i) => i !== index);
    if (index === currentIndex) {
      set({
        queue: nextQueue,
        currentIndex: -1,
        streamUrl: null,
        isPlaying: false,
      });
    } else if (index < currentIndex) {
      set({ queue: nextQueue, currentIndex: currentIndex - 1 });
    } else {
      set({ queue: nextQueue });
    }
  },

  clearQueue: () => {
    lastKnownPositionSec = 0;
    set({
      queue: [],
      currentIndex: -1,
      streamUrl: null,
      isPlaying: false,
      qualityLabel: '',
      relatedTracks: [],
      savedPositionSec: 0,
    });
    const s = get();
    schedulePersistPlaybackState({
      queue: [],
      currentIndex: -1,
      playMode: s.playMode,
      volume: s.volume,
      playbackRate: s.playbackRate,
      positionSec: 0,
    });
  },

  setIsPlaying: (isPlaying) => set({ isPlaying }),

  togglePlayMode: () => {
    const order: PlayMode[] = ['list', 'single', 'shuffle'];
    const current = get().playMode;
    const next = order[(order.indexOf(current) + 1) % order.length];
    set({ playMode: next });
    const s = get();
    schedulePersistPlaybackState({
      queue: s.queue,
      currentIndex: s.currentIndex,
      playMode: next,
      volume: s.volume,
      playbackRate: s.playbackRate,
      positionSec: lastKnownPositionSec,
    });
  },

  setVolume: (volume) => {
    const clamped = Math.min(1, Math.max(0, volume));
    set({ volume: clamped });
    const s = get();
    schedulePersistPlaybackState({
      queue: s.queue,
      currentIndex: s.currentIndex,
      playMode: s.playMode,
      volume: clamped,
      playbackRate: s.playbackRate,
      positionSec: lastKnownPositionSec,
    });
  },

  setPlaybackRate: (rate) => {
    const clamped = Math.min(2, Math.max(0.5, rate));
    set({ playbackRate: clamped });
    const s = get();
    schedulePersistPlaybackState({
      queue: s.queue,
      currentIndex: s.currentIndex,
      playMode: s.playMode,
      volume: s.volume,
      playbackRate: clamped,
      positionSec: lastKnownPositionSec,
    });
  },

  setSleepTimerMinutes: (minutes) => {
    if (!minutes || minutes <= 0) {
      set({ sleepTimer: null });
      return;
    }
    set({ sleepTimer: { mode: 'duration', endAt: Date.now() + minutes * 60_000 } });
  },

  setSleepTimerAfterTrack: () => {
    set({ sleepTimer: { mode: 'after_track' } });
  },

  clearSleepTimer: () => {
    set({ sleepTimer: null });
  },

  persistPlaybackPosition: (sec) => {
    if (!Number.isFinite(sec) || sec < 0) return;
    lastKnownPositionSec = sec;
    const s = get();
    if (s.queue.length === 0 || s.currentIndex < 0) return;
    schedulePersistPlaybackState({
      queue: s.queue,
      currentIndex: s.currentIndex,
      playMode: s.playMode,
      volume: s.volume,
      playbackRate: s.playbackRate,
      positionSec: Math.floor(sec),
    });
  },

  consumeSavedPosition: () => {
    const pos = get().savedPositionSec;
    if (pos > 0) {
      set({ savedPositionSec: 0 });
      return pos;
    }
    return null;
  },

  setPlaybackProgress: (ratio) => {
    const clamped = Math.min(1, Math.max(0, Number.isFinite(ratio) ? ratio : 0));
    set({ playbackProgress: clamped });
  },

  requestTogglePlay: () => {
    set((s) => ({ togglePlayNonce: s.togglePlayNonce + 1 }));
  },

  nextTrack: async () => {
    const { queue, currentIndex, playMode, autoContinueBili, playedBvids } = get();
    if (queue.length === 0) return;

    if (playMode === 'shuffle' && queue.length > 1) {
      let nextIdx = currentIndex;
      do {
        nextIdx = Math.floor(Math.random() * queue.length);
      } while (nextIdx === currentIndex);
      await get().playTrackAt(nextIdx);
      return;
    }

    const nextIdx = currentIndex + 1;
    if (nextIdx < queue.length) {
      await get().playTrackAt(nextIdx);
      return;
    }

    // Reached the end of queue: follow Bilibili recommendation if enabled
    if (autoContinueBili && currentIndex >= 0) {
      const currentTrack = queue[currentIndex];
      let candidates = get().relatedTracks;
      if (candidates.length === 0 && currentTrack) {
        try {
          candidates = await biliApi.getRelatedTracks(currentTrack.bvid);
          set({ relatedTracks: candidates });
        } catch {
          candidates = [];
        }
      }

      const queuedBvids = new Set(queue.map((t) => t.bvid));
      const playedSet = new Set(playedBvids);
      const picked = candidates.find(
        (c) => !queuedBvids.has(c.bvid) && !playedSet.has(c.bvid),
      );

      if (picked) {
        await get().addTracks([picked], true);
        return;
      }
    }

    // Fallback: loop back to start of queue
    await get().playTrackAt(0);
  },

  prevTrack: async () => {
    const { queue, currentIndex } = get();
    if (queue.length === 0) return;
    const prevIdx = currentIndex <= 0 ? queue.length - 1 : currentIndex - 1;
    await get().playTrackAt(prevIdx);
  },

  retryCurrentTrack: async () => {
    const { currentIndex } = get();
    if (currentIndex >= 0) {
      await get().playTrackAt(currentIndex);
    }
  },

  setError: (error) => set({ error }),
  clearError: () => set({ error: null }),
}));
