'use client';

/**
 * The picker's floating surface: 412 px (320 for permissions alone), its own palette, above the
 * composer, and never taller than the room Radix measures there. A question opened from inside it (the cache warning, Unattended) takes the focus
 * without closing it, so the menu stays behind the question. Escape first takes back what an
 * element holding it has open (a sweep, an ask, the permissions panel).
 */
import type { ComponentProps } from 'react';
import { PopoverContent } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { useComposerCard } from '../../composer-card-context';
import { takeReturnToField } from '../open-config-menu';

const insideQuestion = (target: EventTarget | null) =>
  target instanceof Element && target.closest('[role=alertdialog],[role=dialog]') != null;

const holdsEscape = (target: EventTarget | null) =>
  target instanceof Element && target.closest('[data-holds-escape]') != null;

export function PickerPopover({ className, onEscapeKeyDown, ...props }: ComponentProps<typeof PopoverContent>) {
  const card = useComposerCard();
  return (
    <PopoverContent
      side="top"
      onEscapeKeyDown={(event) => {
        if (holdsEscape(event.target)) event.preventDefault();
        onEscapeKeyDown?.(event);
      }}
      onPointerDownOutside={() => takeReturnToField(card)}
      onCloseAutoFocus={(event) => {
        const field = takeReturnToField(card);
        if (!field) return;
        event.preventDefault();
        field.focus();
      }}
      sideOffset={6}
      collisionPadding={8}
      onFocusOutside={(event) => insideQuestion(event.target) && event.preventDefault()}
      className={cn(
        'max-h-(--radix-popover-content-available-height) w-[412px] max-w-[calc(100dvw-1rem)] gap-0 overflow-hidden rounded-[10px] bg-picker p-0 text-picker-ink shadow-picker ring-0',
        className,
      )}
      {...props}
    />
  );
}
