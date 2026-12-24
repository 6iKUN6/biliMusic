import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { useRef, useState, type ReactNode, type TouchEvent } from 'react';
import { IconButton } from '../components/IconButton';
import { cn } from '../utils/cn';

export interface SheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  headerAction?: ReactNode;
  children: ReactNode;
  className?: string;
}

export function Sheet({
  open,
  onOpenChange,
  title,
  description,
  headerAction,
  children,
  className,
}: SheetProps) {
  const [dragX, setDragX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const touchRef = useRef<{
    startX: number;
    startY: number;
    startTime: number;
    axis: 'none' | 'x' | 'y';
  } | null>(null);

  const handleTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    const t = e.touches[0];
    if (!t) return;
    touchRef.current = {
      startX: t.clientX,
      startY: t.clientY,
      startTime: performance.now(),
      axis: 'none',
    };
  };

  const handleTouchMove = (e: TouchEvent<HTMLDivElement>) => {
    const st = touchRef.current;
    const t = e.touches[0];
    if (!st || !t) return;
    const dx = t.clientX - st.startX;
    const dy = t.clientY - st.startY;

    if (st.axis === 'none') {
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.25 && dx > 0) {
        st.axis = 'x';
        setDragging(true);
      } else if (Math.abs(dy) > 10) {
        st.axis = 'y';
        return;
      } else {
        return;
      }
    }

    if (st.axis === 'x') {
      setDragX(Math.max(0, dx));
    }
  };

  const handleTouchEnd = () => {
    const st = touchRef.current;
    touchRef.current = null;
    if (!st || st.axis !== 'x') {
      setDragging(false);
      setDragX(0);
      return;
    }
    const elapsed = Math.max(1, performance.now() - st.startTime);
    const velocity = dragX / elapsed; // px per ms
    setDragging(false);
    if (dragX > 85 || velocity > 0.45) {
      setDragX(0);
      onOpenChange(false);
    } else {
      setDragX(0);
    }
  };

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="bm-overlay-anim fixed inset-0 z-40 bg-black/25 backdrop-blur-[1px]" />
        <DialogPrimitive.Content
          aria-describedby={description ? undefined : undefined}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={handleTouchEnd}
          style={
            dragX > 0 || dragging
              ? {
                  transform: `translate3d(${dragX}px, 0, 0)`,
                  transition: dragging ? 'none' : 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)',
                  animation: 'none',
                }
              : { transition: 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)' }
          }
          className={cn(
            'bm-sheet-anim fixed top-0 bottom-0 right-0 z-50 flex h-[100dvh] max-h-[100dvh] w-96 max-w-[90vw] flex-col border-l border-[var(--bm-border)] bg-[var(--bm-bg-elevated)] shadow-[var(--bm-shadow-md)] outline-none',
            className,
          )}
        >
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--bm-border)] px-5 pb-3.5 pt-[max(14px,calc(env(safe-area-inset-top,0px)+10px))] md:py-4">
            <div className="min-w-0">
              <DialogPrimitive.Title className="text-sm font-bold text-[var(--bm-text-primary)]">
                {title}
              </DialogPrimitive.Title>
              {description && (
                <DialogPrimitive.Description className="mt-0.5 text-xs text-[var(--bm-text-muted)]">
                  {description}
                </DialogPrimitive.Description>
              )}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {headerAction}
              <DialogPrimitive.Close asChild>
                <IconButton size="sm" aria-label="Close">
                  <X className="h-4 w-4" />
                </IconButton>
              </DialogPrimitive.Close>
            </div>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto p-3 pb-[max(20px,calc(env(safe-area-inset-bottom,0px)+16px))] md:pb-3">
            {children}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
