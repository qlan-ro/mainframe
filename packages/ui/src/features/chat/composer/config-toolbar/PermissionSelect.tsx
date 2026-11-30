'use client';

/**
 * The composer's permissions control: the mode by name (C6), or "Planning ·
 * then Auto-Edits" while plan mode is on (C1). NOT disabled while the chat is
 * running: a change applies to the next action.
 *
 * Tone is the only place Unattended shows (C13): `warning` ink on a tinted
 * chip. Auto is warning ink alone. Auto shows only for an adapter advertising
 * capabilities.autoMode; the label is still resolved off the full list so a
 * chat carrying a mode this adapter can't offer never renders the raw wire
 * string.
 */

import { useState } from 'react';
import { ChevronDown, ListChecks, Shield } from 'lucide-react';
import type { AdapterInfo, Chat, ExecutionMode, ProviderConfig } from '@qlan-ro/mainframe-types';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { ComposerHint } from '../composer-card-context';
import { PERMISSION_MODES, permissionLabel, type ModeTone } from './permission-modes';
import { toolbarButton } from './toolbar-button';

export interface PermissionSelectProps {
  chat: Chat;
  setPermissionMode: (mode: ExecutionMode) => void;
  providerDefaults?: ProviderConfig;
  /** Resolved adapter for this chat; gates the Auto option. Null/absent while the catalog loads. */
  adapter?: AdapterInfo | null;
  className?: string;
}

export function currentPermission(chat: Chat, providerDefaults?: ProviderConfig): ExecutionMode {
  return chat.permissionMode ?? providerDefaults?.defaultMode ?? 'default';
}

export function permissionDisplay(chat: Chat, providerDefaults?: ProviderConfig) {
  const requested = currentPermission(chat, providerDefaults);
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

interface PermissionItemsProps {
  mode: ExecutionMode;
  planning: boolean;
  autoAllowed: boolean;
  onSelect: (mode: ExecutionMode) => void;
}

/** The mode list, shared by this menu and the combined chip's. */
export function PermissionItems({ mode, planning, autoAllowed, onSelect }: PermissionItemsProps) {
  const offered = PERMISSION_MODES.filter((m) => m.id !== 'auto' || autoAllowed);
  return (
    <DropdownMenuGroup>
      <DropdownMenuRadioGroup value={mode}>
        {offered.map((m) => (
          <ComposerHint key={m.id} label={m.description}>
            <DropdownMenuRadioItem
              value={m.id}
              onSelect={() => onSelect(m.id)}
              data-testid={`composer-permission-mode-select-option-${m.id}`}
              className="items-start"
              title={m.description}
              aria-description={m.description}
            >
              <span className="flex min-w-0 flex-col">
                <span className={cn('font-medium', m.tone != null && 'text-warning')}>{m.label}</span>
                <span className="text-meta/[1.35] font-normal text-muted-foreground">
                  {m.id === 'acceptEdits'
                    ? 'Edits applied, commands ask'
                    : m.id === 'auto'
                      ? 'The agent decides what needs approval'
                      : m.description}
                </span>
              </span>
            </DropdownMenuRadioItem>
          </ComposerHint>
        ))}
      </DropdownMenuRadioGroup>
      {planning && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuLabel
            data-testid="composer-permission-planning-note"
            className="max-w-64 text-xs font-normal whitespace-normal"
          >
            Plan mode is active. Your choice applies once the plan is approved.
          </DropdownMenuLabel>
        </>
      )}
    </DropdownMenuGroup>
  );
}

export function PermissionSelect({
  chat,
  setPermissionMode,
  providerDefaults,
  adapter,
  className,
}: PermissionSelectProps) {
  const [open, setOpen] = useState(false);
  const { mode, planning, requested, requestedPlanning, requestHint } = permissionDisplay(chat, providerDefaults);
  const status = permissionStatus(mode, planning);
  const description = requestHint ? `${status} · ${requestHint}` : status;
  const Icon = planning ? ListChecks : Shield;

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <ComposerHint label={`Permissions: ${description} · ⇧⇥ to switch`}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            data-testid="composer-permission-mode-select"
            data-permissions-control
            data-planning={planning || undefined}
            aria-label={`Permission mode: ${description}`}
            title={description}
            className={toolbarButton(
              open,
              cn(
                'shrink-0 px-[calc(--spacing(2)-1px)] font-medium @max-[421px]/composer:gap-1 @max-[421px]/composer:px-[calc(--spacing(1)-1px)]',
                permissionInk(mode, planning),
                permissionTone(mode, planning),
                className,
              ),
            )}
          >
            <Icon className="size-4 shrink-0" />
            <span>
              {planning ? 'Planning' : permissionLabel(mode)}
              {planning && <span className="font-normal text-muted-foreground"> · then {permissionLabel(mode)}</span>}
            </span>
            {requestHint && (
              <span
                aria-hidden="true"
                data-testid="permission-mode-mismatch"
                className="size-1.5 shrink-0 rounded-full bg-warning"
              />
            )}
            <ChevronDown
              className={cn(
                'size-3 shrink-0',
                planning || toneOf(mode) == null ? 'text-muted-foreground' : 'text-warning',
              )}
            />
          </button>
        </DropdownMenuTrigger>
      </ComposerHint>
      <DropdownMenuContent
        align="start"
        side="top"
        sideOffset={6}
        collisionPadding={8}
        className="w-72.5 min-w-0 max-w-[calc(100dvw-1rem)]"
      >
        <PermissionItems
          mode={requested}
          planning={requestedPlanning}
          autoAllowed={adapter?.capabilities.autoMode === true}
          onSelect={setPermissionMode}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
