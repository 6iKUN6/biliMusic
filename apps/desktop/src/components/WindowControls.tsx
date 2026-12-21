import { useEffect, useState } from 'react';
import { Copy, Minus, Square, X } from 'lucide-react';
import { getCurrentWindow } from '@tauri-apps/api/window';

export function isMacDesktop(): boolean {
  if (typeof navigator === 'undefined') return true;
  return /Mac/i.test(navigator.platform || navigator.userAgent);
}

export function isDesktopTauri(): boolean {
  if (typeof window === 'undefined') return false;
  const isTauri = '__TAURI_INTERNALS__' in window;
  const isMobileUa = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
  return isTauri && !isMobileUa;
}

/**
 * Custom frameless window controls rendered on Windows/Linux desktop only.
 * macOS uses native Overlay traffic lights on the top-left.
 */
export function WindowControls() {
  const [maximized, setMaximized] = useState(false);

  const shouldRender = isDesktopTauri() && !isMacDesktop();

  useEffect(() => {
    if (!shouldRender) return;
    const win = getCurrentWindow();
    void win.isMaximized().then(setMaximized).catch(() => {});
    const unlistenPromise = win.onResized(() => {
      void win.isMaximized().then(setMaximized).catch(() => {});
    });
    return () => {
      void unlistenPromise.then((fn) => fn());
    };
  }, [shouldRender]);

  if (!shouldRender) return null;

  const win = getCurrentWindow();

  return (
    <div className="ml-1 flex items-center gap-1 border-l border-[var(--bm-border)] pl-2 shrink-0">
      <button
        type="button"
        onClick={() => void win.minimize()}
        aria-label="最小化"
        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--bm-text-secondary)] transition-colors hover:bg-[var(--bm-bg-hover)] hover:text-[var(--bm-text-primary)] cursor-pointer"
      >
        <Minus className="h-3.5 w-3.5" strokeWidth={2} />
      </button>

      <button
        type="button"
        onClick={() => void win.toggleMaximize()}
        aria-label={maximized ? '还原窗口' : '最大化'}
        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--bm-text-secondary)] transition-colors hover:bg-[var(--bm-bg-hover)] hover:text-[var(--bm-text-primary)] cursor-pointer"
      >
        {maximized ? (
          <Copy className="h-3 w-3" strokeWidth={2} />
        ) : (
          <Square className="h-3 w-3" strokeWidth={2} />
        )}
      </button>

      <button
        type="button"
        onClick={() => void win.close()}
        aria-label="关闭到托盘"
        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--bm-text-secondary)] transition-colors hover:bg-[var(--bm-danger)] hover:text-white cursor-pointer"
      >
        <X className="h-4 w-4" strokeWidth={2} />
      </button>
    </div>
  );
}
