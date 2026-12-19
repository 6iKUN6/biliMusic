import type { HTMLAttributes } from 'react';
import { cn } from '../utils/cn';

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: 'brand' | 'neutral' | 'success';
}

export function Badge({ variant = 'brand', className, ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center px-2 py-0.5 text-[11px] font-medium rounded-full',
        {
          'bg-[var(--bm-brand-soft)] text-[var(--bm-brand)]': variant === 'brand',
          'bg-[var(--bm-bg-subtle)] text-[var(--bm-text-secondary)]': variant === 'neutral',
          'bg-emerald-50 text-emerald-600': variant === 'success',
        },
        className,
      )}
      {...props}
    />
  );
}
