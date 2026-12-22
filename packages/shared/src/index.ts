export interface VideoPage {
  cid: number;
  page: number;
  part: string;
  duration: number;
}

export interface VideoInfo {
  bvid: string;
  aid: number;
  title: string;
  desc: string;
  cover: string;
  author: string;
  authorMid: number;
  authorFace: string;
  duration: number;
  pages: VideoPage[];
}

export interface SearchResultItem {
  bvid: string;
  aid: number;
  title: string;
  author: string;
  authorMid: number;
  cover: string;
  duration: number;
  playCount: number;
}

export interface FavFolder {
  id: number;
  title: string;
  mediaCount: number;
}

export interface FavMediaItem {
  bvid: string;
  aid: number;
  title: string;
  author: string;
  authorMid: number;
  cover: string;
  duration: number;
  pageCount: number;
}

export interface Artist {
  mid: number;
  name: string;
  face: string;
  sign?: string | null;
}

export interface Track {
  /** Unique key: `${bvid}_${cid}` */
  id: string;
  bvid: string;
  aid?: number;
  cid: number;
  title: string;
  subtitle?: string;
  author: string;
  authorMid?: number | null;
  cover: string;
  duration: number;
  page: number;
}

export interface AudioStreamInfo {
  streamUrl: string;
  qualityId: number;
  qualityLabel: string;
  mimeType: string;
  bandwidth: number;
}

export type PlayMode = 'list' | 'single' | 'shuffle';

export type AuthMode = 'guest' | 'logged_in';

export interface UserProfile {
  mid: number;
  uname: string;
  face: string;
  vipStatus: number;
}

export interface AuthState {
  mode: AuthMode;
  user: UserProfile | null;
}

export interface Playlist {
  id: string;
  name: string;
  description?: string;
  cover?: string;
  tracks: Track[];
  createdAt: number;
  updatedAt: number;
}

export interface SkipSegment {
  start: number;
  end: number;
  category: string;
  source: string;
}

export interface TrackTrim {
  trackId: string;
  startSec: number | null;
  endSec: number | null;
}

export interface DanmakuItem {
  time: number;
  text: string;
}

export interface CacheStats {
  fileCount: number;
  totalBytes: number;
}

export interface AppVersionInfo {
  nativeVersion: string;
  webVersion: string;
  isHotUpdated: boolean;
  platform: string;
}

export interface UpdateCheckResult {
  hasUpdate: boolean;
  updateKind: 'none' | 'web' | 'native';
  currentVersion: string;
  nativeVersion: string;
  latestVersion: string;
  minNativeVersion?: string | null;
  notes: string;
  releaseUrl: string;
  webBundleUrl?: string | null;
  webBundleSha256?: string | null;
  webBundleSize?: number | null;
}

export interface DiagnosticEntry {
  id: string;
  timestamp: number;
  level: string;
  source: string;
  message: string;
  nativeVersion: string;
  os: string;
  arch: string;
}

export interface LyricLine {
  from: number;
  to: number;
  content: string;
}

export interface LyricsResponse {
  lines: LyricLine[];
  sourceLabel: string;
  isAi: boolean;
  requiresLogin: boolean;
}

export interface PlayHistoryItem extends Track {
  playedAt: number;
  playCount: number;
}

export interface BackupImportSummary {
  playlistsImported: number;
  tracksImported: number;
  artistsImported: number;
  historyImported: number;
  trimsImported: number;
  settingsImported: number;
}

export interface LanSyncSessionInfo {
  code: string;
  ip: string;
  port: number;
  url: string;
  syncUrl: string;
  expiresAt: number;
}

/**
 * Format Bilibili subtitle lines into standard `[mm:ss.xx]` LRC lyrics text.
 */
export function formatLyricsAsLrc(lines: LyricLine[], title?: string, author?: string): string {
  const header: string[] = [];
  if (title) header.push(`[ti:${title}]`);
  if (author) header.push(`[ar:${author}]`);
  const body = lines.map((line) => {
    const secs = Math.max(0, line.from);
    const mm = String(Math.floor(secs / 60)).padStart(2, '0');
    const ss = String(Math.floor(secs % 60)).padStart(2, '0');
    const xx = String(Math.floor((secs % 1) * 100)).padStart(2, '0');
    return `[${mm}:${ss}.${xx}]${line.content}`;
  });
  return [...header, ...body].join('\n');
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val >= 100 ? Math.round(val) : val.toFixed(1)} ${units[idx]}`;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${pad(mins)}:${pad(secs)}`;
  }
  return `${pad(mins)}:${pad(secs)}`;
}

export function formatPlayCount(count: number): string {
  if (count >= 10000) {
    return `${(count / 10000).toFixed(1)}万`;
  }
  return String(count);
}

/**
 * Extract BV ID from raw BV string or Bilibili URL.
 */
export function extractBvid(input: string): string | null {
  const match = input.trim().match(/BV[0-9A-Za-z]{10}/);
  return match ? match[0] : null;
}

/**
 * Convert a parsed VideoInfo into one or more playable Track items.
 */
export function videoInfoToTracks(info: VideoInfo): Track[] {
  const isMultiPart = info.pages.length > 1;
  return info.pages.map((p) => ({
    id: `${info.bvid}_${p.cid}`,
    bvid: info.bvid,
    aid: info.aid,
    cid: p.cid,
    title: isMultiPart ? `${info.title} - P${p.page} ${p.part}` : info.title,
    subtitle: isMultiPart ? p.part : undefined,
    author: info.author,
    authorMid: info.authorMid,
    cover: info.cover,
    duration: p.duration || info.duration,
    page: p.page,
  }));
}
