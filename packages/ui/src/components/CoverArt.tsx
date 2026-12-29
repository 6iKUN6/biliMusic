import { useEffect, useState } from 'react';
import { Disc3, Play } from 'lucide-react';
import { cn } from '../utils/cn';

export interface CoverArtProps {
  src?: string;
  alt?: string;
  size?: 'sm' | 'md' | 'lg';
  playing?: boolean;
  onClick?: () => void;
  className?: string;
}

export function CoverArt({
  src,
  alt = 'cover',
  size = 'md',
  playing = false,
  onClick,
  className,
}: CoverArtProps) {
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    setLoaded(false);
  }, [src]);

  const sizeClass = {
    sm: 'h-10 w-10 rounded-lg',
    md: 'h-12 w-12 rounded-xl',
    lg: 'h-36 w-36 rounded-2xl shadow-sm',
  }[size];

  return (
    <div
      onClick={onClick}
      className={cn(
        'group relative overflow-hidden bg-[var(--bm-brand-soft)] shrink-0 flex items-center justify-center ring-1 ring-inset ring-black/6',
        onClick && 'cursor-pointer',
        sizeClass,
        className,
      )}
    >
      {src ? (
        <img
          src={src}
          alt={alt}
          loading="lazy"
          referrerPolicy="no-referrer"
          onLoad={() => setLoaded(true)}
          className={cn(
            'h-full w-full object-cover transition-all duration-300 group-hover:scale-105',
            loaded ? 'opacity-100' : 'opacity-0',
          )}
        />
      ) : (
        <Disc3 className="h-5 w-5 text-[var(--bm-brand)] opacity-60" strokeWidth={1.75} />
      )}

      {onClick && (
        <div
          className={cn(
            'absolute inset-0 flex items-center justify-center bg-black/30 transition-opacity',
            playing ? 'opacity-100' : 'opacity-0 group-hover:opacity-100',
          )}
        >
          <div className="flex h-7 w-7 items-center justify-center rounded-full bg-[var(--bm-brand)] text-white shadow">
            <Play className="h-3.5 w-3.5 fill-current translate-x-[1px]" />
          </div>
        </div>
      )}
    </div>
  );
}
