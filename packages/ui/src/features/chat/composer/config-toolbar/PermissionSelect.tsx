'use client';

/**
 * The composer's permissions control: the mode by name as plain text (C6, #626), or "Planning ·
 * then Auto-Edits" while plan mode is on (C1). NOT disabled while the chat is
 * running: a change applies to the next action.
 *
 * Tone is the only place Unattended shows (C13): `warning` ink on a tinted
 * chip. Auto is warning ink alone. Auto shows only for an adapter advertising
 * capabilities.autoMode; the label is still resolved off the full list so a
 * chat carrying a mode this adapter can't offer never renders the raw wire
 * string.
 */

import { useEffect, useRef, useState } from 'react';
import type { Chat, ExecutionMode } from '@qlan-ro/mainframe-types';
import { Popover, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { ComposerHint } from '../composer-card-context';
import { PermissionSection } from './model-picker/PermissionSection';
import { PickerPopover } from './model-picker/PickerPopover';
import type { PermissionControl } from './model-picker/picker-props';
import { PERMISSION_MODES, permissionLabel, type ModeTone } from './permission-modes';
import { toolbarButton } from './toolbar-button';

export interface PermissionSelectProps {
  chat: Chat;
  control: PermissionControl;
  className?: string;
}

export function currentPermission(chat: Chat): ExecutionMode {
  return chat.permissionMode ?? 'default';
}

export function permissionDisplay(chat: Chat) {
  const requested = currentPermission(chat);
  const requestedPlanning = chat.planMode === true;
  const effective = chat.effectivePermissionMode;
  const planning = effective === undefined ? requestedPlanning : effective === 'plan';
  const mode = effective === undefined || effective === 'plan' ? requested : effective;
  const differs = mode !== requested || planning !== requestedPlanning;
  const requestHint = differs ? `Requested: ${permissionStatus(requested, requestedPlanning)}` : undefined;
  return { mode, planning, requested, requestedPlanning, requestHint };
}

const toneOf = (mode: ExecutionMode): ModeTone => PERMISSION_MODES.find((m) => m.id === mode)?.tone;

export function permissionInk(mode: ExecutionMode, planning: boolean): string | undefined {
  if (planning) return 'text-accent-ink';
  return toneOf(mode) == null ? undefined : 'text-warning';
}

export function permissionTone(mode: ExecutionMode, planning: boolean): string {
  return cn(
    'border',
    !planning && toneOf(mode) === 'warning'
      ? 'border-warning-border bg-warning-surface hover:bg-warning-surface'
      : 'border-transparent',
  );
}

/** "Interactive", or "Planning · then Auto-Edits". */
export function permissionStatus(mode: ExecutionMode, planning: boolean): string {
  return planning ? `Planning · then ${permissionLabel(mode)}` : permissionLabel(mode);
}

export function PermissionSelect({ chat, control, className }: PermissionSelectProps) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const button = trigger.current;
    if (!open || !button) return;
    const observer = new ResizeObserver(() => {
      if (getComputedStyle(button).display === 'none') setOpen(false);
    });
    observer.observe(button);
    return () => observer.disconnect();
  }, [open]);
  const { mode, planning, requestHint } = permissionDisplay(chat);
  const status = permissionStatus(mode, planning);
  const description = requestHint ? `${status} · ${requestHint}` : status;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <ComposerHint label={`Permissions: ${description} · ⇧⇥ to switch`}>
        <PopoverTrigger asChild>
          <button
            type="button"
            ref={trigger}
            data-testid="composer-permission-mode-select"
            data-permissions-control
            data-planning={planning || undefined}
            aria-haspopup="dialog"
            aria-label={`Permission mode: ${description}`}
            title={description}
            className={toolbarButton(
              open,
              cn(
                'shrink-0 px-[calc(--spacing(2)-1px)] @max-[421px]/composer:gap-1 @max-[421px]/composer:px-[calc(--spacing(1)-1px)]',
                permissionInk(mode, planning),
                permissionTone(mode, planning),
                className,
              ),
            )}
          >
            <span>
              {planning ? 'Planning' : permissionLabel(mode)}
              {planning && <span className="text-muted-foreground"> · then {permissionLabel(mode)}</span>}
            </span>
            {requestHint && (
              <span
                aria-hidden="true"
                data-testid="permission-mode-mismatch"
                className="size-1.5 shrink-0 rounded-full bg-warning"
              />
            )}
          </button>
        </PopoverTrigger>
      </ComposerHint>
      <PickerPopover align="start" aria-label="Permissions" data-testid="composer-permission-popover" className="w-80">
        <PermissionSection control={control} />
      </PickerPopover>
    </Popover>
  );
}
