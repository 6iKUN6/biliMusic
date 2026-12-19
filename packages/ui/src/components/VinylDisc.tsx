import { Disc3 } from 'lucide-react';
import { cn } from '../utils/cn';

export interface VinylDiscProps {
  src?: string;
  alt?: string;
  playing?: boolean;
  onClick?: () => void;
  className?: string;
}

export function VinylDisc({
  src,
  alt = 'cover',
  playing = false,
  onClick,
  className,
}: VinylDiscProps) {
  return (
    <div className={cn('relative inline-flex items-center justify-center pt-7 pb-2', className)}>
      {/* Minimalist Tonearm (pivots onto vinyl when playing, lifts when paused) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-0 left-1/2 z-20 origin-[16px_16px] transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
        style={{
          transform: playing ? 'translateX(6px) rotate(0deg)' : 'translateX(6px) rotate(-26deg)',
        }}
      >
        <svg width="96" height="128" viewBox="0 0 96 128" fill="none">
          {/* Pivot base */}
          <circle cx="16" cy="16" r="13" fill="var(--bm-bg-elevated)" stroke="var(--bm-border-strong)" strokeWidth="2" />
          <circle cx="16" cy="16" r="5" fill="var(--bm-brand)" />
          {/* Arm rod */}
          <path
            d="M16 16 L46 68 L38 98"
            stroke="var(--bm-text-secondary)"
            strokeWidth="4.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {/* Cartridge head */}
          <rect
            x="30"
            y="94"
            width="13"
            height="20"
            rx="3.5"
            transform="rotate(15 36.5 104)"
            fill="var(--bm-text-primary)"
          />
          <circle cx="35" cy="111" r="2" fill="var(--bm-brand)" />
        </svg>
      </div>

      {/* Outer translucent halo ring */}
      <div
        onClick={onClick}
        className={cn(
          'relative flex h-64 w-64 sm:h-72 sm:w-72 items-center justify-center rounded-full p-2.5',
          'bg-black/[0.05] dark:bg-white/[0.06] shadow-[var(--bm-shadow-md)]',
          onClick && 'cursor-pointer',
        )}
      >
        {/* Rotating Vinyl Record */}
        <div
          className={cn(
            'bm-vinyl-spin relative flex h-full w-full items-center justify-center rounded-full shadow-inner',
            !playing && 'bm-vinyl-paused',
          )}
          style={{
            background:
              'radial-gradient(circle at center, #111115 0%, #1d1d24 44%, #131318 46%, #202028 52%, #14141a 58%, #22222c 64%, #15151b 70%, #20202a 76%, #14141a 83%, #1c1c24 92%, #0e0e12 100%)',
          }}
        >
          {/* Subtle specular sheen across vinyl grooves */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-full opacity-25"
            style={{
              background:
                'conic-gradient(from 25deg, transparent 0deg, rgba(255,255,255,0.45) 28deg, transparent 60deg, transparent 180deg, rgba(255,255,255,0.35) 210deg, transparent 245deg)',
            }}
          />

          {/* Centered Circular Cover Art */}
          <div className="relative h-[64%] w-[64%] overflow-hidden rounded-full bg-[var(--bm-brand-soft)] ring-4 ring-[#121216] shadow-md flex items-center justify-center">
            {src ? (
              <img
                src={src}
                alt={alt}
                referrerPolicy="no-referrer"
                draggable={false}
                className="h-full w-full object-cover"
              />
            ) : (
              <Disc3 className="h-14 w-14 text-[var(--bm-brand)] opacity-60" strokeWidth={1.5} />
            )}

            {/* Center spindle hole */}
            <div className="pointer-events-none absolute h-5 w-5 rounded-full bg-[var(--bm-bg-app)] ring-2 ring-[var(--bm-brand)]/70 shadow-inner" />
          </div>
        </div>
      </div>
    </div>
  );
}
