import type { HTMLAttributes } from 'react';
import { cn } from '../utils/cn';

export function Skeleton({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'animate-pulse rounded-[var(--bm-radius-sm)] bg-[var(--bm-bg-subtle)]',
        className,
      )}
      {...props}
    />
  );
}

export interface TrackListSkeletonProps {
  rows?: number;
  compact?: boolean;
  className?: string;
}

export function TrackListSkeleton({
  rows = 6,
  compact = false,
  className,
}: TrackListSkeletonProps) {
  return (
    <div className={cn('space-y-1', className)}>
      {Array.from({ length: rows }).map((_, idx) => (
        <div
          key={idx}
          className={cn(
            'flex items-center justify-between gap-3 rounded-xl px-2.5 md:px-3',
            compact ? 'py-1.5' : 'py-2',
          )}
        >
          <div className="flex min-w-0 flex-1 items-center gap-3">
            {!compact && <Skeleton className="hidden md:block h-3.5 w-5 shrink-0" />}
            <Skeleton className="h-10 w-10 shrink-0 rounded-lg" />
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton
                className="h-3.5"
                style={{ width: `${56 + ((idx * 17) % 28)}%` }}
              />
              <Skeleton
                className="h-2.5"
                style={{ width: `${28 + ((idx * 13) % 22)}%` }}
              />
            </div>
          </div>
          {!compact && <Skeleton className="hidden md:block h-3 w-24 shrink-0" />}
          <Skeleton className="h-3 w-10 shrink-0" />
        </div>
      ))}
    </div>
  );
}

export interface DetailHeroSkeletonProps {
  mediaShape?: 'circle' | 'rounded';
  className?: string;
}

export function DetailHeroSkeleton({
  mediaShape = 'rounded',
  className,
}: DetailHeroSkeletonProps) {
  return (
    <div
      className={cn(
        'flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl border border-[var(--bm-border)] bg-[var(--bm-bg-elevated)] p-4 sm:p-5',
        className,
      )}
    >
      <div className="flex items-center gap-4 min-w-0 flex-1">
        <Skeleton
          className={cn(
            'shrink-0',
            mediaShape === 'circle' ? 'h-16 w-16 rounded-full' : 'h-24 w-24 sm:h-32 sm:w-32 rounded-2xl',
          )}
        />
        <div className="min-w-0 flex-1 space-y-2.5">
          <Skeleton className="h-4 w-24 rounded-full" />
          <Skeleton className="h-5 w-48 max-w-full" />
          <Skeleton className="h-3 w-64 max-w-full" />
        </div>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <Skeleton className="h-8 w-24 rounded-[var(--bm-radius-sm)]" />
        <Skeleton className="h-8 w-20 rounded-[var(--bm-radius-sm)]" />
      </div>
    </div>
  );
}
