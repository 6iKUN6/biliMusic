export type NativeMediaAction = 'toggle' | 'prev' | 'next';

interface AndroidMediaBridge {
  updatePlayback: (title: string, artist: string, isPlaying: boolean) => void;
  stop: () => void;
}

declare global {
  interface Window {
    BiliMusicAndroidMedia?: AndroidMediaBridge;
    __BILIMUSIC_NATIVE_MEDIA__?: (action: NativeMediaAction) => void;
  }
}

/**
 * Push current track & play state to the Android Foreground Service notification
 * (no-op on desktop / iOS / browser).
 */
export function syncAndroidMediaNotification(
  title: string | null,
  author: string | null,
  isPlaying: boolean,
): void {
  const bridge = typeof window !== 'undefined' ? window.BiliMusicAndroidMedia : undefined;
  if (!bridge) return;
  try {
    if (!title) {
      bridge.stop();
    } else {
      bridge.updatePlayback(title, author || 'BiliMusic', isPlaying);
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
): () => void {
  if (typeof window === 'undefined') return () => {};
  window.__BILIMUSIC_NATIVE_MEDIA__ = handler;
  return () => {
    if (window.__BILIMUSIC_NATIVE_MEDIA__ === handler) {
      delete window.__BILIMUSIC_NATIVE_MEDIA__;
    }
  };
}
