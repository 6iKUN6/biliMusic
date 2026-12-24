import { invoke } from '@tauri-apps/api/core';
import { isMobileDevice, openMobileExternalUrl } from './nativeMedia';
import type {
  AppVersionInfo,
  Artist,
  AudioStreamInfo,
  BackupImportSummary,
  CacheStats,
  DanmakuItem,
  DiagnosticEntry,
  FavFolder,
  FavMediaItem,
  LanSyncSessionInfo,
  LyricsResponse,
  PlayHistoryItem,
  Playlist,
  SearchResultItem,
  SkipSegment,
  Track,
  TrackTrim,
  UpdateCheckResult,
  UserProfile,
  VideoInfo,
} from '@bili-music/shared';

export interface QrCodeData {
  url: string;
  qrcodeKey: string;
}

export interface QrPollResult {
  code: number;
  message: string;
  loggedIn: boolean;
  user: UserProfile | null;
}

export type SearchOrder = 'totalrank' | 'click' | 'stow' | 'pubdate';

export const biliApi = {
  getProxyPort: () => invoke<number>('get_proxy_port'),
  parseVideo: (input: string) => invoke<VideoInfo>('parse_video', { input }),
  searchVideos: (
    keyword: string,
    page = 1,
    options?: { order?: SearchOrder; musicOnly?: boolean },
  ) =>
    invoke<SearchResultItem[]>('search_videos', {
      keyword,
      page,
      order: options?.order ?? 'totalrank',
      musicOnly: options?.musicOnly ?? false,
    }),
  getFavFolders: (mid: number) => invoke<FavFolder[]>('get_fav_folders', { mid }),
  getFavMedias: (mediaId: number, page = 1) =>
    invoke<FavMediaItem[]>('get_fav_medias', { mediaId, page }),
  reportPlayHistory: (aid: number, cid: number, playedTime = 0) =>
    invoke<void>('report_play_history', { aid, cid, playedTime }),
  getRelatedTracks: (bvid: string) => invoke<Track[]>('get_related_tracks', { bvid }),
  getDailyRecommendations: (page = 1, excludeBvids: string[] = []) =>
    invoke<Track[]>('get_daily_recommendations', { page, excludeBvids }),
  getArtistInfo: (mid: number) => invoke<Artist>('get_artist_info', { mid }),
  getArtistVideos: (mid: number, page = 1, keyword?: string) =>
    invoke<SearchResultItem[]>('get_artist_videos', { mid, page, keyword: keyword || null }),
  getSkipSegments: (bvid: string, cid: number) =>
    invoke<SkipSegment[]>('get_skip_segments', { bvid, cid }),
  getDanmaku: (cid: number) => invoke<DanmakuItem[]>('get_danmaku', { cid }),
  getLyrics: (bvid: string, cid: number) => invoke<LyricsResponse>('get_lyrics', { bvid, cid }),
  getSearchSuggestions: (term: string) =>
    invoke<string[]>('get_search_suggestions', { term }),
  getAudioMeta: (bvid: string, cid: number) =>
    invoke<AudioStreamInfo>('get_audio_meta', { bvid, cid }),
  prefetchAudio: (bvid: string, cid: number) =>
    invoke<void>('prefetch_audio', { bvid, cid }),
  getAudioCacheStats: () => invoke<CacheStats>('get_audio_cache_stats'),
  clearLocalAudioCache: () => invoke<void>('clear_local_audio_cache'),
  generateLoginQr: () => invoke<QrCodeData>('generate_login_qr'),
  pollLoginQr: (qrcodeKey: string) => invoke<QrPollResult>('poll_login_qr', { qrcodeKey }),
  getAuthUser: () => invoke<UserProfile | null>('get_auth_user'),
  logoutAccount: () => invoke<void>('logout_account'),

  // Local SQLite Playlists & Settings
  listPlaylists: () => invoke<Playlist[]>('list_playlists'),
  createPlaylist: (name: string, description?: string) =>
    invoke<Playlist>('create_playlist', { name, description }),
  deletePlaylist: (playlistId: string) => invoke<void>('delete_playlist', { playlistId }),
  renamePlaylist: (playlistId: string, name: string) =>
    invoke<void>('rename_playlist', { playlistId, name }),
  addTrackToPlaylist: (playlistId: string, track: Track) =>
    invoke<void>('add_track_to_playlist', { playlistId, track }),
  addTracksToPlaylist: (playlistId: string, tracks: Track[]) =>
    invoke<void>('add_tracks_to_playlist', { playlistId, tracks }),
  removeTrackFromPlaylist: (playlistId: string, trackId: string) =>
    invoke<void>('remove_track_from_playlist', { playlistId, trackId }),
  getSetting: (key: string) => invoke<string | null>('get_setting', { key }),
  setSetting: (key: string, value: string) => invoke<void>('set_setting', { key, value }),
  getTrackTrim: (trackId: string) => invoke<TrackTrim | null>('get_track_trim', { trackId }),
  setTrackTrim: (trackId: string, startSec: number | null, endSec: number | null) =>
    invoke<TrackTrim>('set_track_trim', { trackId, startSec, endSec }),
  clearTrackTrim: (trackId: string) => invoke<void>('clear_track_trim', { trackId }),
  listFavoriteArtists: () => invoke<Artist[]>('list_favorite_artists'),
  saveFavoriteArtist: (artist: Artist) => invoke<void>('save_favorite_artist', { artist }),
  removeFavoriteArtist: (mid: number) => invoke<void>('remove_favorite_artist', { mid }),
  listSearchHistory: () => invoke<string[]>('list_search_history'),
  addSearchHistory: (keyword: string) => invoke<void>('add_search_history', { keyword }),
  removeSearchHistory: (keyword: string) => invoke<void>('remove_search_history', { keyword }),
  clearSearchHistory: () => invoke<void>('clear_search_history'),
  recordPlayHistory: (track: Track) => invoke<void>('record_play_history', { track }),
  listPlayHistory: (limit = 100) => invoke<PlayHistoryItem[]>('list_play_history', { limit }),
  removePlayHistory: (trackId: string) => invoke<void>('remove_play_history', { trackId }),
  clearPlayHistory: () => invoke<void>('clear_play_history'),
  exportLocalBackup: () => invoke<string>('export_local_backup'),
  importLocalBackup: (json: string) =>
    invoke<BackupImportSummary>('import_local_backup', { json }),
  startLanSync: () => invoke<LanSyncSessionInfo>('start_lan_sync'),
  stopLanSync: () => invoke<void>('stop_lan_sync'),
  pullLanSync: (input: string, code?: string) =>
    invoke<BackupImportSummary>('pull_lan_sync', { input, code: code || null }),
  openBiliVideo: async (bvid: string, page?: number) => {
    const query = page && page > 1 ? `?p=${page}` : '';
    const url = `https://www.bilibili.com/video/${bvid}${query}`;
    if (isMobileDevice()) {
      openMobileExternalUrl(url);
      return;
    }
    try {
      await invoke<void>('open_external_url', { url });
    } catch {
      openMobileExternalUrl(url);
    }
  },
  openExternalUrl: async (url: string) => {
    if (isMobileDevice()) {
      openMobileExternalUrl(url);
      return;
    }
    try {
      await invoke<void>('open_external_url', { url });
    } catch {
      openMobileExternalUrl(url);
    }
  },
  getAppVersionInfo: () => invoke<AppVersionInfo>('get_app_version_info'),
  checkForUpdate: () => invoke<UpdateCheckResult>('check_for_update'),
  installWebUpdate: (params: {
    url: string;
    sha256: string;
    version: string;
    minNativeVersion: string;
  }) => invoke<void>('install_web_update', params),
  applyWebUpdate: () => invoke<void>('apply_web_update'),
  rollbackWebUpdate: () => invoke<void>('rollback_web_update'),
  appendDiagnosticLog: (level: string, source: string, message: string) =>
    invoke<void>('append_diagnostic_log', { level, source, message }),
  getDiagnosticReport: () => invoke<string>('get_diagnostic_report'),
  listDiagnosticLogs: () => invoke<DiagnosticEntry[]>('list_diagnostic_logs'),
  clearDiagnosticLogs: () => invoke<void>('clear_diagnostic_logs'),
  setMiniMode: (enabled: boolean) => invoke<boolean>('set_mini_mode', { enabled }),
  setMiniAlwaysOnTop: (enabled: boolean) =>
    invoke<boolean>('set_mini_always_on_top', { enabled }),
  syncTrayPlaybackState: (title: string | null, author: string | null, isPlaying: boolean) =>
    invoke<void>('sync_tray_playback_state', { title, author, isPlaying }),
};
