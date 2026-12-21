import type { InputHTMLAttributes, ReactNode, Ref } from 'react';
import { cn } from '../utils/cn';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  leftIcon?: ReactNode;
  rightSlot?: ReactNode;
  inputRef?: Ref<HTMLInputElement>;
}

export function Input({ leftIcon, rightSlot, inputRef, className, ...props }: InputProps) {
  return (
    <div
      className={cn(
        'flex items-center gap-2 h-9 px-3.5 rounded-[var(--bm-radius-full)]',
        'bg-[var(--bm-bg-subtle)] border border-[var(--bm-border)] transition-all duration-150',
        'focus-within:bg-[var(--bm-bg-elevated)] focus-within:border-[var(--bm-brand)] focus-within:ring-3 focus-within:ring-[var(--bm-brand-ring)]',
        className,
      )}
    >
      {leftIcon && (
        <span className="inline-flex items-center justify-center text-[var(--bm-text-muted)] shrink-0">
          {leftIcon}
        </span>
      )}
      <input
        ref={inputRef}
        className="w-full min-w-0 bg-transparent text-[13px] text-[var(--bm-text-primary)] placeholder:text-[var(--bm-text-muted)] outline-none select-text"
        {...props}
      />
      {rightSlot && <div className="inline-flex items-center shrink-0">{rightSlot}</div>}
    </div>
  );
}
