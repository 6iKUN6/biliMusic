export type NativeMediaAction = 'toggle' | 'prev' | 'next';

interface AndroidMediaBridge {
  updatePlayback: (
    title: string,
    artist: string,
    coverUrl: string,
    isPlaying: boolean,
    positionMs: number,
    durationMs: number,
  ) => void;
  stop: () => void;
  openBiliLogin?: (loginUrl: string) => boolean;
  openExternalUrl?: (url: string) => boolean;
}

declare global {
  interface Window {
    BiliMusicAndroidMedia?: AndroidMediaBridge;
    __BILIMUSIC_NATIVE_MEDIA__?: (action: NativeMediaAction) => void;
    __BILIMUSIC_NATIVE_SEEK__?: (positionSec: number) => void;
    __BILIMUSIC_ANDROID_BACK__?: () => boolean;
  }
}

export function isMobileDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
}

/**
 * Launch Bilibili mobile App directly to the QR login authorization page.
 * Uses native Android Intent (with browser fallback) on Android, or URL scheme on iOS.
 */
export function openBiliAppLogin(loginUrl: string): boolean {
  const bridge = typeof window !== 'undefined' ? window.BiliMusicAndroidMedia : undefined;
  if (bridge?.openBiliLogin) {
    try {
      return bridge.openBiliLogin(loginUrl);
    } catch {
      return false;
    }
  }
  if (typeof window !== 'undefined') {
    const deepLink = `bilibili://browser/?url=${encodeURIComponent(loginUrl)}`;
    window.location.href = deepLink;
    return true;
  }
  return false;
}

/**
 * Open an external URL (e.g. Bilibili video page or GitHub) on Android/iOS.
 * Uses native Android Intent.ACTION_VIEW when available, falling back to browser navigation.
 */
export function openMobileExternalUrl(url: string): boolean {
  const bridge = typeof window !== 'undefined' ? window.BiliMusicAndroidMedia : undefined;
  if (bridge?.openExternalUrl) {
    try {
      if (bridge.openExternalUrl(url)) {
        return true;
      }
    } catch {
      // fall through
    }
  }
  if (typeof window !== 'undefined') {
    const opened = window.open(url, '_blank', 'noopener,noreferrer');
    if (opened) return true;
    const link = document.createElement('a');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    return true;
  }
  return false;
}

/**
 * Register a handler for Android hardware/gesture Back press.
 * Return `true` if handled in-app, `false` to move the app to background.
 */
export function registerAndroidBackHandler(handler: () => boolean): () => void {
  if (typeof window === 'undefined') return () => {};
  window.__BILIMUSIC_ANDROID_BACK__ = handler;
  return () => {
    if (window.__BILIMUSIC_ANDROID_BACK__ === handler) {
      delete window.__BILIMUSIC_ANDROID_BACK__;
    }
  };
}

/**
 * Push current track metadata, cover art, play state, and position/duration
 * to the Android Foreground Service notification (no-op on desktop / iOS / browser).
 */
export function syncAndroidMediaNotification(params: {
  title: string | null;
  author: string | null;
  cover: string | null;
  isPlaying: boolean;
  positionSec: number;
  durationSec: number;
}): void {
  const bridge = typeof window !== 'undefined' ? window.BiliMusicAndroidMedia : undefined;
  if (!bridge) return;
  try {
    if (!params.title) {
      bridge.stop();
    } else {
      const posMs = Math.max(0, Math.round((params.positionSec || 0) * 1000));
      const durMs = Math.max(0, Math.round((params.durationSec || 0) * 1000));
      bridge.updatePlayback(
        params.title,
        params.author || 'BiliMusic',
        params.cover || '',
        params.isPlaying,
        posMs,
        durMs,
      );
    }
  } catch {
    // ignore bridge errors
  }
}

/**
 * Subscribe to media actions dispatched from the Android notification shade / lock screen.
 */
export function registerAndroidMediaActionHandler(
  handler: (action: NativeMediaAction) => void,
  onSeek?: (positionSec: number) => void,
): () => void {
  if (typeof window === 'undefined') return () => {};
  window.__BILIMUSIC_NATIVE_MEDIA__ = handler;
  if (onSeek) {
    window.__BILIMUSIC_NATIVE_SEEK__ = onSeek;
  }
  return () => {
    if (window.__BILIMUSIC_NATIVE_MEDIA__ === handler) {
      delete window.__BILIMUSIC_NATIVE_MEDIA__;
    }
    if (onSeek && window.__BILIMUSIC_NATIVE_SEEK__ === onSeek) {
      delete window.__BILIMUSIC_NATIVE_SEEK__;
    }
  };
}
