'use client';

import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { ExecutionMode } from '@qlan-ro/mainframe-types';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ProviderDot } from '@/features/shared/ProviderDot';
import { cn } from '@/lib/utils';
import { ComposerHint } from '../composer-card-context';
import { ModelMenu, activeModel, type ModelMenuProps } from './ModelMenu';
import {
  PermissionItems,
  permissionDisplay,
  permissionInk,
  permissionStatus,
  permissionTone,
} from './PermissionSelect';
import { MODEL_LOCKED_HINT, nextTurnNotes } from './model-report';
import { toolbarButton } from './toolbar-button';

interface CombinedSelectProps extends ModelMenuProps {
  /** True while a turn is running: the model locks, the permissions don't. */
  disabled: boolean;
  setPermissionMode: (mode: ExecutionMode) => void;
  className?: string;
}

export function CombinedSelect({ disabled, setPermissionMode, className, ...menu }: CombinedSelectProps) {
  const [open, setOpen] = useState(false);
  const active = activeModel(menu);
  const { activeId, modelLabel } = active;
  const { mode, planning, requested, requestedPlanning, requestHint } = permissionDisplay(
    menu.chat,
    menu.providerDefaults,
  );
  const status = permissionStatus(mode, planning);
  const { label, notes } = nextTurnNotes(active, disabled);
  const rest = [status, requestHint].filter(Boolean);
  const summary = [label, ...notes.slice(1), ...rest].join(' · ');

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <ComposerHint label={`${[...notes, ...rest].join(' · ')} · ⇧⇥ to switch permissions`}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            data-testid="composer-model-permission-select"
            data-permissions-control
            aria-label={`Model and permissions: ${summary}`}
            style={open ? { pointerEvents: 'auto' } : undefined}
            className={toolbarButton(
              open,
              cn(
                permissionTone(mode, planning),
                'px-[calc(--spacing(1.5)-1px)] text-ink-secondary @max-[240px]/composer:h-auto @max-[240px]/composer:min-h-7',
                className,
              ),
            )}
          >
            <ProviderDot adapterId={activeId} />
            <span className="flex min-w-0 items-baseline">
              <span className="min-w-0 truncate @max-[321px]/composer:hidden">{modelLabel}&nbsp;·&nbsp;</span>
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
            <ChevronDown className="size-3 shrink-0 text-muted-foreground @max-[385px]/composer:hidden" />
          </button>
        </DropdownMenuTrigger>
      </ComposerHint>
      <DropdownMenuContent
        align="start"
        side="top"
        sideOffset={6}
        collisionPadding={8}
        className={cn('min-w-0 max-w-[calc(100dvw-1rem)]', menu.adapters.length >= 3 ? 'w-72.5' : 'w-65')}
      >
        {disabled ? (
          <DropdownMenuLabel className="text-meta font-normal">{MODEL_LOCKED_HINT}</DropdownMenuLabel>
        ) : (
          open && <ModelMenu {...menu} />
        )}
        <DropdownMenuSeparator />
        <DropdownMenuLabel>Permissions</DropdownMenuLabel>
        <PermissionItems
          mode={requested}
          planning={requestedPlanning}
          autoAllowed={menu.adapter?.capabilities.autoMode === true}
          onSelect={setPermissionMode}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
