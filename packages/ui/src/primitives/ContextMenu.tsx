import * as ContextMenuPrimitive from '@radix-ui/react-context-menu';
import { ChevronRight } from 'lucide-react';
import type { ComponentPropsWithoutRef } from 'react';
import { cn } from '../utils/cn';

export const ContextMenu = ContextMenuPrimitive.Root;
export const ContextMenuTrigger = ContextMenuPrimitive.Trigger;
export const ContextMenuSub = ContextMenuPrimitive.Sub;

export function ContextMenuContent({
  className,
  ...props
}: ComponentPropsWithoutRef<typeof ContextMenuPrimitive.Content>) {
  return (
    <ContextMenuPrimitive.Portal>
      <ContextMenuPrimitive.Content
        className={cn(
          'z-50 min-w-[11rem] overflow-hidden rounded-[var(--bm-radius-md)] border border-[var(--bm-border)] bg-[var(--bm-bg-elevated)] p-1 text-[var(--bm-text-primary)] shadow-[var(--bm-shadow-md)]',
          className,
        )}
        {...props}
      />
    </ContextMenuPrimitive.Portal>
  );
}

export function ContextMenuItem({
  className,
  destructive = false,
  ...props
}: ComponentPropsWithoutRef<typeof ContextMenuPrimitive.Item> & {
  destructive?: boolean;
}) {
  return (
    <ContextMenuPrimitive.Item
      className={cn(
        'relative flex cursor-pointer select-none items-center gap-2 rounded-[var(--bm-radius-sm)] px-2.5 py-2 text-xs font-medium outline-none transition-colors',
        'data-[disabled]:pointer-events-none data-[disabled]:opacity-40',
        destructive
          ? 'text-[var(--bm-danger)] focus:bg-red-50'
          : 'text-[var(--bm-text-primary)] focus:bg-[var(--bm-brand-soft)] focus:text-[var(--bm-brand)]',
        className,
      )}
      {...props}
    />
  );
}

export function ContextMenuSubTrigger({
  className,
  children,
  ...props
}: ComponentPropsWithoutRef<typeof ContextMenuPrimitive.SubTrigger>) {
  return (
    <ContextMenuPrimitive.SubTrigger
      className={cn(
        'flex cursor-pointer select-none items-center justify-between gap-2 rounded-[var(--bm-radius-sm)] px-2.5 py-2 text-xs font-medium outline-none transition-colors',
        'text-[var(--bm-text-primary)] focus:bg-[var(--bm-brand-soft)] focus:text-[var(--bm-brand)] data-[state=open]:bg-[var(--bm-brand-soft)] data-[state=open]:text-[var(--bm-brand)]',
        className,
      )}
      {...props}
    >
      <span className="flex items-center gap-2">{children}</span>
      <ChevronRight className="h-3.5 w-3.5 opacity-60" />
    </ContextMenuPrimitive.SubTrigger>
  );
}

export function ContextMenuSubContent({
  className,
  ...props
}: ComponentPropsWithoutRef<typeof ContextMenuPrimitive.SubContent>) {
  return (
    <ContextMenuPrimitive.Portal>
      <ContextMenuPrimitive.SubContent
        className={cn(
          'z-50 min-w-[10rem] overflow-hidden rounded-[var(--bm-radius-md)] border border-[var(--bm-border)] bg-[var(--bm-bg-elevated)] p-1 text-[var(--bm-text-primary)] shadow-[var(--bm-shadow-md)]',
          className,
        )}
        {...props}
      />
    </ContextMenuPrimitive.Portal>
  );
}

export function ContextMenuSeparator({
  className,
  ...props
}: ComponentPropsWithoutRef<typeof ContextMenuPrimitive.Separator>) {
  return (
    <ContextMenuPrimitive.Separator
      className={cn('-mx-1 my-1 h-px bg-[var(--bm-border)]', className)}
      {...props}
    />
  );
}
