'use client';

/**
 * Below 400 px the model and the permissions share one chip (C6). It opens the model picker with
 * the permissions inline; while a turn runs only the permissions can change.
 */
import { FadeName } from '@/features/chat/parts/FadeName';
import { useState } from 'react';
import { Popover, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { ComposerHint } from '../composer-card-context';
import { activeModel } from './active-model';
import { ModelPicker } from './model-picker/ModelPicker';
import { PickerPopover } from './model-picker/PickerPopover';
import type { ModelMenuProps } from './model-picker/picker-props';
import { permissionDisplay, permissionInk, permissionStatus, permissionTone } from './PermissionSelect';
import { nextTurnNotes } from './model-report';
import { toolbarButton } from './toolbar-button';

interface CombinedSelectProps extends ModelMenuProps {
  /** True while a turn is running: the model locks, the permissions don't. */
  disabled: boolean;
  className?: string;
}

export function CombinedSelect({ disabled, className, ...menu }: CombinedSelectProps) {
  const [open, setOpen] = useState(false);
  const active = activeModel(menu);
  const { modelLabel } = active;
  const { mode, planning, requestHint } = permissionDisplay(menu.chat);
  const status = permissionStatus(mode, planning);
  const { label, notes } = nextTurnNotes(active, disabled);
  const rest = [status, requestHint].filter(Boolean);
  const summary = [label, ...notes.slice(1), ...rest].join(' · ');

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <ComposerHint label={`${[...notes, ...rest].join(' · ')} · ⇧⇥ to switch permissions`}>
        <PopoverTrigger asChild>
          <button
            type="button"
            data-testid="composer-model-permission-select"
            data-model-control
            data-permissions-control
            aria-haspopup="dialog"
            aria-label={`Model and permissions: ${summary}`}
            className={toolbarButton(
              open,
              cn(
                permissionTone(mode, planning),
                'px-[calc(--spacing(1.5)-1px)] text-ink-secondary @max-[240px]/composer:h-auto @max-[240px]/composer:min-h-7',
                className,
              ),
            )}
          >
            <span className="flex min-w-0 items-baseline">
              <FadeName className="@max-[321px]/composer:hidden">{modelLabel}&nbsp;·&nbsp;</FadeName>
              <span
                className={cn(
                  'shrink-0 @max-[240px]/composer:shrink @max-[240px]/composer:whitespace-normal',
                  permissionInk(mode, planning),
                )}
              >
                {status}
              </span>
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
      <PickerPopover
        align="start"
        aria-label="Model and permissions"
        data-testid="composer-model-permission-popover"
        onOpenAutoFocus={(event) => event.preventDefault()}
      >
        {open && <ModelPicker {...menu} combined modelLocked={disabled} onClose={() => setOpen(false)} />}
      </PickerPopover>
    </Popover>
  );
}
