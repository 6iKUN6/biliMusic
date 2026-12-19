import { User } from 'lucide-react';
import { cn } from '../utils/cn';

export interface AvatarProps {
  src?: string | null;
  alt?: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export function Avatar({ src, alt = 'avatar', size = 'md', className }: AvatarProps) {
  const sizeClass = {
    sm: 'h-7 w-7',
    md: 'h-9 w-9',
    lg: 'h-12 w-12',
  }[size];

  if (!src) {
    return (
      <div
        className={cn(
          'inline-flex items-center justify-center rounded-full bg-[var(--bm-brand-soft)] text-[var(--bm-brand)] shrink-0',
          sizeClass,
          className,
        )}
      >
        <User className="h-4 w-4" />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      className={cn(
        'rounded-full object-cover border border-[var(--bm-border)] shrink-0',
        sizeClass,
        className,
      )}
    />
  );
}
