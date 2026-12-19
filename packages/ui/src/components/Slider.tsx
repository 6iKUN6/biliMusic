import { useRef, useState, type PointerEvent } from 'react';
import { cn } from '../utils/cn';

export interface SliderProps {
  value: number;
  max: number;
  min?: number;
  disabled?: boolean;
  onChange?: (value: number) => void;
  onCommit?: (value: number) => void;
  className?: string;
}

export function Slider({
  value,
  max,
  min = 0,
  disabled = false,
  onChange,
  onCommit,
  className,
}: SliderProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);

  const safeMax = max > min ? max : min + 1;
  const clamped = Math.min(Math.max(value, min), safeMax);
  const percent = ((clamped - min) / (safeMax - min)) * 100;

  const calcValue = (clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return clamped;
    const ratio = Math.min(Math.max((clientX - rect.left) / rect.width, 0), 1);
    return min + ratio * (safeMax - min);
  };

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    const next = calcValue(e.clientX);
    onChange?.(next);
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragging || disabled) return;
    const next = calcValue(e.clientX);
    onChange?.(next);
  };

  const handlePointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragging || disabled) return;
    setDragging(false);
    const next = calcValue(e.clientX);
    onCommit?.(next);
  };

  return (
    <div
      ref={trackRef}
      role="slider"
      aria-valuemin={min}
      aria-valuemax={safeMax}
      aria-valuenow={clamped}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      className={cn(
        'group relative flex h-4 w-full items-center cursor-pointer touch-none',
        disabled && 'opacity-50 cursor-not-allowed',
        className,
      )}
    >
      <div className="relative h-1 w-full rounded-full bg-[var(--bm-border-strong)] group-hover:h-1.5 transition-all">
        <div
          className="absolute inset-y-0 left-0 rounded-full bg-[var(--bm-brand)]"
          style={{ width: `${percent}%` }}
        />
        <div
          className={cn(
            'absolute top-1/2 -translate-x-1/2 -translate-y-1/2 h-3 w-3 rounded-full bg-[var(--bm-brand)] border-2 border-white shadow-sm transition-transform',
            dragging ? 'scale-125 opacity-100' : 'scale-0 group-hover:scale-100 opacity-0 group-hover:opacity-100',
          )}
          style={{ left: `${percent}%` }}
        />
      </div>
    </div>
  );
}
