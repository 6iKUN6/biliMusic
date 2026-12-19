import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cn } from '../utils/cn';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'soft' | 'ghost' | 'outline';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  icon?: ReactNode;
}

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  icon,
  className,
  children,
  disabled,
  ...props
}: ButtonProps) {
  return (
    <button
      disabled={disabled || loading}
      className={cn(
        'inline-flex items-center justify-center gap-1.5 font-medium leading-none whitespace-nowrap transition-all duration-150 cursor-pointer select-none shrink-0',
        'disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.98]',
        {
          'bg-[var(--bm-brand)] text-[var(--bm-text-on-brand)] hover:bg-[var(--bm-brand-hover)] active:bg-[var(--bm-brand-active)] shadow-[var(--bm-shadow-brand)]':
            variant === 'primary',
          'bg-[var(--bm-brand-soft)] text-[var(--bm-brand)] hover:bg-[var(--bm-brand-soft-hover)]':
            variant === 'soft',
          'bg-transparent text-[var(--bm-text-secondary)] hover:bg-[var(--bm-bg-hover)] hover:text-[var(--bm-text-primary)]':
            variant === 'ghost',
          'bg-[var(--bm-bg-elevated)] text-[var(--bm-text-primary)] border border-[var(--bm-border-strong)] hover:border-[var(--bm-brand)] hover:text-[var(--bm-brand)]':
            variant === 'outline',
        },
        {
          'h-8 px-3 text-xs rounded-[var(--bm-radius-sm)]': size === 'sm',
          'h-9 px-4 text-[13px] rounded-[var(--bm-radius-sm)]': size === 'md',
          'h-10 px-5 text-sm rounded-[var(--bm-radius-md)]': size === 'lg',
        },
        className,
      )}
      {...props}
    >
      {loading ? (
        <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent shrink-0" />
      ) : icon ? (
        <span className="inline-flex items-center justify-center shrink-0">{icon}</span>
      ) : null}
      {children}
    </button>
  );
}
