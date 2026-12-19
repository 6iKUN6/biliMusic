import type { ReactNode } from 'react';
import { cn } from '../utils/cn';

export interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}

export function EmptyState({ icon, title, description, action, className }: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center text-center py-14 px-6',
        className,
      )}
    >
      {icon && (
        <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--bm-brand-soft)] text-[var(--bm-brand)]">
          {icon}
        </div>
      )}
      <h4 className="text-sm font-semibold text-[var(--bm-text-primary)]">{title}</h4>
      {description && (
        <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-[var(--bm-text-muted)]">
          {description}
        </p>
      )}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
