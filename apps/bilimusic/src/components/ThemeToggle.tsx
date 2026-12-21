import { useEffect, useState, type MouseEvent } from 'react';
import { Moon, Sun } from 'lucide-react';
import { IconButton, Tooltip } from '@bili-music/ui';
import {
  applyThemeMode,
  getStoredThemeMode,
  resolveTheme,
  subscribeThemeChange,
  type ResolvedTheme,
  type ThemeMode,
} from '../lib/theme';

export function ThemeToggle() {
  const [resolved, setResolved] = useState<ResolvedTheme>(() =>
    resolveTheme(getStoredThemeMode()),
  );

  useEffect(() => {
    const initialMode = getStoredThemeMode();
    setResolved(applyThemeMode(initialMode));
    return subscribeThemeChange((_mode, nextResolved) => {
      setResolved(nextResolved);
    });
  }, []);

  const isDark = resolved === 'bili-pink-dark';

  const handleToggle = (e: MouseEvent<HTMLButtonElement>) => {
    const nextMode: ThemeMode = isDark ? 'light' : 'dark';
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const startViewTransition = (
      document as Document & {
        startViewTransition?: (cb: () => void) => { ready: Promise<void> };
      }
    ).startViewTransition;

    if (!startViewTransition || reducedMotion) {
      setResolved(applyThemeMode(nextMode));
      return;
    }

    const rect = e.currentTarget.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const endRadius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y),
    );

    const transition = startViewTransition.call(document, () => {
      setResolved(applyThemeMode(nextMode));
    });

    void transition.ready.then(() => {
      document.documentElement.animate(
        {
          clipPath: [
            `circle(0px at ${x}px ${y}px)`,
            `circle(${endRadius}px at ${x}px ${y}px)`,
          ],
        },
        {
          duration: 480,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          pseudoElement: '::view-transition-new(root)',
        },
      );
    });
  };

  return (
    <Tooltip content={isDark ? '切换到浅色模式' : '切换到深色模式'} side="bottom">
      <IconButton
        size="md"
        variant="ghost"
        onClick={handleToggle}
        aria-label={isDark ? '切换到浅色模式' : '切换到深色模式'}
        className="border border-[var(--bm-border)] bg-[var(--bm-bg-elevated)] hover:border-[var(--bm-brand)] hover:text-[var(--bm-brand)]"
      >
        {isDark ? (
          <Sun className="h-4 w-4 text-amber-400" strokeWidth={2} />
        ) : (
          <Moon className="h-4 w-4" strokeWidth={1.9} />
        )}
      </IconButton>
    </Tooltip>
  );
}
