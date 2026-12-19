import { cn } from '../utils/cn';

export function PlayingEqualizer({ className }: { className?: string }) {
  return (
    <span
      aria-label="Playing"
      className={cn('inline-flex h-3.5 items-end gap-[2px] shrink-0', className)}
    >
      <span
        className="bm-eq-bar w-[2.5px] h-full rounded-full bg-[var(--bm-brand)]"
        style={{ animationDelay: '0ms' }}
      />
      <span
        className="bm-eq-bar w-[2.5px] h-full rounded-full bg-[var(--bm-brand)]"
        style={{ animationDelay: '220ms' }}
      />
      <span
        className="bm-eq-bar w-[2.5px] h-full rounded-full bg-[var(--bm-brand)]"
        style={{ animationDelay: '440ms' }}
      />
    </span>
  );
}
