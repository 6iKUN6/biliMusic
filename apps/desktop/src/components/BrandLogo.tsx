import { cn } from '@bili-music/ui';
import appLogo from '../assets/logo.png';

export type BrandLogoVariant = 'white-pink' | 'pink-white';

interface BrandLogoProps {
  variant?: BrandLogoVariant;
  size?: 'sm' | 'md' | 'lg';
  onClick?: () => void;
  className?: string;
}

export function BrandLogo({
  variant = 'white-pink',
  size = 'md',
  onClick,
  className,
}: BrandLogoProps) {
  const sizeClass = {
    sm: 'h-8 w-8 rounded-lg p-1',
    md: 'h-9 w-9 rounded-xl p-1',
    lg: 'h-12 w-12 rounded-2xl p-1.5',
  }[size];

  return (
    <div
      onClick={onClick}
      className={cn(
        'inline-flex shrink-0 items-center justify-center transition-all duration-150 select-none',
        onClick && 'cursor-pointer active:scale-95',
        variant === 'white-pink'
          ? 'bg-white ring-1 ring-[var(--bm-border)] shadow-[var(--bm-shadow-sm)]'
          : 'bg-[var(--bm-brand)] shadow-[var(--bm-shadow-brand)]',
        sizeClass,
        className,
      )}
    >
      <img
        src={appLogo}
        alt="BiliMusic"
        draggable={false}
        className={cn(
          'h-full w-full object-contain',
          variant === 'pink-white' && 'brightness-0 invert',
        )}
      />
    </div>
  );
}
