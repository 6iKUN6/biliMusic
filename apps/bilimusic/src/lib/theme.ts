export type ThemeMode = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'bili-pink' | 'bili-pink-dark';

const MODE_KEY = 'bilimusic_theme_mode';
const LEGACY_KEY = 'bilimusic_theme';
const EVENT_NAME = 'bilimusic:theme-change';

export function getSystemTheme(): ResolvedTheme {
  if (typeof window === 'undefined') return 'bili-pink';
  return window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'bili-pink-dark'
    : 'bili-pink';
}

export function getStoredThemeMode(): ThemeMode {
  if (typeof window === 'undefined') return 'system';
  const saved = window.localStorage.getItem(MODE_KEY);
  if (saved === 'system' || saved === 'light' || saved === 'dark') {
    return saved;
  }
  const legacy = window.localStorage.getItem(LEGACY_KEY);
  if (legacy === 'bili-pink-dark') return 'dark';
  if (legacy === 'bili-pink') return 'light';
  return 'system';
}

export function resolveTheme(mode: ThemeMode): ResolvedTheme {
  if (mode === 'dark') return 'bili-pink-dark';
  if (mode === 'light') return 'bili-pink';
  return getSystemTheme();
}

export function applyThemeMode(mode: ThemeMode): ResolvedTheme {
  const resolved = resolveTheme(mode);
  document.documentElement.setAttribute('data-theme', resolved);
  window.localStorage.setItem(MODE_KEY, mode);
  window.localStorage.setItem(LEGACY_KEY, resolved);
  window.dispatchEvent(new CustomEvent(EVENT_NAME, { detail: { mode, resolved } }));
  return resolved;
}

export function subscribeThemeChange(cb: (mode: ThemeMode, resolved: ResolvedTheme) => void) {
  const handleCustom = () => {
    const mode = getStoredThemeMode();
    cb(mode, resolveTheme(mode));
  };

  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  const handleSystem = () => {
    const mode = getStoredThemeMode();
    if (mode === 'system') {
      const resolved = resolveTheme('system');
      document.documentElement.setAttribute('data-theme', resolved);
      window.localStorage.setItem(LEGACY_KEY, resolved);
      cb('system', resolved);
    }
  };

  window.addEventListener(EVENT_NAME, handleCustom);
  mq.addEventListener('change', handleSystem);
  return () => {
    window.removeEventListener(EVENT_NAME, handleCustom);
    mq.removeEventListener('change', handleSystem);
  };
}
