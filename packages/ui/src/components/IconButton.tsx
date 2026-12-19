import type { ButtonHTMLAttributes } from 'react';
import { cn } from '../utils/cn';

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'ghost' | 'soft' | 'brand';
  size?: 'sm' | 'md' | 'lg';
  active?: boolean;
}

export function IconButton({
  variant = 'ghost',
  size = 'md',
  active = false,
  className,
  ...props
}: IconButtonProps) {
  return (
    <button
      type={props.type ?? 'button'}
      className={cn(
        'inline-flex items-center justify-center rounded-full shrink-0 transition-all duration-150 cursor-pointer leading-none',
        'disabled:opacity-35 disabled:cursor-not-allowed active:scale-95',
        {
          'text-[var(--bm-text-secondary)] hover:bg-[var(--bm-bg-hover)] hover:text-[var(--bm-text-primary)]':
            variant === 'ghost' && !active,
          'text-[var(--bm-brand)] bg-[var(--bm-brand-soft)] hover:bg-[var(--bm-brand-soft-hover)]':
            (variant === 'ghost' && active) || variant === 'soft',
          'bg-[var(--bm-brand)] text-[var(--bm-text-on-brand)] hover:bg-[var(--bm-brand-hover)] active:bg-[var(--bm-brand-active)] shadow-[var(--bm-shadow-brand)]':
            variant === 'brand',
        },
        {
          'h-7 w-7': size === 'sm',
          'h-9 w-9': size === 'md',
          'h-10 w-10': size === 'lg',
        },
        className,
      )}
      {...props}
    />
  );
}
