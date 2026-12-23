'use client';

/**
 * ComposerToolbar — the permissions on the left; the context ring, the model
 * and the send controls on the right (C4, #626). Below 400px the model and the
 * permissions merge into one chip on the left (C6).
 *
 * Calls useAdapters + useComposerTuning ONCE and fans out resolved props, so
 * no child runs its own hooks. Before the chat loads only the slots render.
 *
 * `variant="side"` (todo #344): the side chat's adapter is a copy of the
 * parent's and locked, so its picker has no provider strip.
 *
 * ⇧⇥ in the field reaches the permissions through `ref.cyclePermission`
 * (C12): it changes the mode, then shows and announces it for a moment.
 */

import { useCallback, useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from 'react';
import type { AdapterInfo, Chat, ExecutionMode } from '@qlan-ro/mainframe-types';
import { useChatExtras } from '../../runtime/chat-extras';
import { useAdapters, useComposerTuning } from './use-composer-tuning';
import { CombinedSelect } from './CombinedSelect';
import { cyclePermission, permissionLabel } from './permission-modes';
import { PermissionSelect, currentPermission, permissionDisplay } from './PermissionSelect';
import type { ModelMenuProps, PermissionControl } from './model-picker/picker-props';
import { ProviderModelSelect } from './ProviderModelSelect';
import { providerSwitchBlockedReason } from './provider-switch';
import { TuningWarningDialog } from './TuningWarningDialog';
import { UnattendedConfirmDialog } from './UnattendedConfirmDialog';
import { useUnattendedGuard, type UnattendedGuard } from './use-unattended-confirm';

const ANNOUNCE_MS = 1400;

export interface ComposerToolbarHandle {
  cyclePermission: () => void;
}

/** Holds a value for a moment. */
function useFlash<T>(ms: number): [T | null, (value: T) => void] {
  const [held, setHeld] = useState<T | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const flash = useCallback(
    (value: T) => {
      clearTimeout(timer.current);
      setHeld(value);
      timer.current = setTimeout(() => setHeld(null), ms);
    },
    [ms],
  );
  return [held, flash];
}

/**
 * The right-hand group. From 400px it shrinks before the permissions do, and only the model gives up
 * width; below that the model has moved into the chip, and below 321px the group wraps onto its own row.
 */
function TrailingGroup({ children }: { children: ReactNode }) {
  return (
    <>
      <span className="min-w-0 flex-1" aria-hidden />
      <div className="flex min-w-0 items-center gap-0.5 @max-[400px]/composer:shrink-0 @max-[321px]/composer:ml-auto @max-[321px]/composer:gap-0">
        {children}
      </div>
    </>
  );
}

/** ⇧⇥ from the field: change the mode, then show and announce it for a moment (C12). */
function usePermissionCycle(
  ref: Ref<ComposerToolbarHandle> | undefined,
  chat: Chat | null | undefined,
  mode: ExecutionMode,
  setPermissionMode: (mode: ExecutionMode) => void,
): ExecutionMode | null {
  const [announced, announce] = useFlash<ExecutionMode>(ANNOUNCE_MS);
  useImperativeHandle(
    ref,
    () => ({
      cyclePermission: () => {
        if (chat == null) return;
        const next = cyclePermission(mode);
        setPermissionMode(next);
        // The mode asked for: the chat still carries the old one until the daemon answers.
        announce(next);
      },
    }),
    [chat, mode, setPermissionMode, announce],
  );
  return announced;
}

function PermissionAnnouncement({ announced, planMode }: { announced: ExecutionMode | null; planMode: boolean }) {
  // Not a Radix tooltip: those take part in the menus' dismiss layers, and this one shows and hides on its own.
  return (
    <span
      role="status"
      aria-live="polite"
      data-testid="composer-permission-announcement"
      className={
        announced
          ? 'absolute bottom-full left-0 z-10 mb-1 rounded-[7px] bg-tooltip px-[9px] py-[5px] text-meta whitespace-nowrap text-tooltip-foreground shadow-tooltip'
          : 'sr-only'
      }
    >
      {announced && `Permissions: ${permissionLabel(announced)}${planMode ? ', after the plan' : ''} · ⇧⇥ to switch`}
    </span>
  );
}

type Tuning = ReturnType<typeof useComposerTuning>;

interface MenuInput {
  tuning: Tuning;
  chat: Chat;
  adapters: AdapterInfo[];
  variant: 'main' | 'side';
  queued: number;
  unattended: UnattendedGuard;
  choosePermission: (mode: ExecutionMode) => void;
}

function permissionControl({ tuning, chat, unattended, choosePermission }: MenuInput): PermissionControl {
  const { mode, planning, requested, requestedPlanning } = permissionDisplay(chat, tuning.providerDefaults);
  return {
    mode,
    planning,
    requested,
    requestedPlanning,
    autoAllowed: tuning.adapter?.capabilities.autoMode === true,
    asking: unattended.open,
    resendsSame: tuning.draftMode,
    onSelect: choosePermission,
  };
}

function menuProps(input: MenuInput): ModelMenuProps {
  const { tuning, chat, adapters, variant, queued } = input;
  const fromName = adapters.find((a) => a.id === chat.adapterId)?.name ?? chat.adapterId;
  return {
    chat,
    adapters,
    adapter: tuning.adapter,
    model: tuning.model,
    nextModel: tuning.nextModel,
    runningModel: tuning.runningModel,
    showCurrentModel: chat.processState != null || tuning.disabled,
    locked: tuning.hasMessages,
    providerDefaults: tuning.providerDefaults,
    setAdapter: tuning.setAdapter,
    setModel: tuning.setModel,
    draftMode: tuning.draftMode,
    setEffort: tuning.setEffort,
    setFeature: tuning.setFeature,
    hideProviderSwitch: variant === 'side',
    switchBlockedReason: providerSwitchBlockedReason(chat, queued, fromName),
    onSwitchProvider: tuning.switchProvider,
    tuningPending: tuning.tuningWarning.pending,
    permissions: permissionControl(input),
  };
}

interface LeadingGroupProps {
  menu: ModelMenuProps;
  tuning: Tuning;
  announced: ExecutionMode | null;
  unattended: UnattendedGuard;
}

/** An open permissions slider takes the focus back from the Unattended question; else the control that asked. */
const permissionSlider = () =>
  document.querySelector<HTMLElement>('[data-testid="composer-permission-slider-track"]') ?? undefined;

/** The permissions, or below 400px the merged model and permissions chip, with their dialogs. */
function LeadingGroup({ menu, tuning, announced, unattended }: LeadingGroupProps) {
  const controls = useRef<HTMLDivElement>(null);
  /** The permissions control on screen: the chip stands in for it in a narrow composer. */
  const permissionsAnchor = () =>
    [...(controls.current?.querySelectorAll<HTMLElement>('[data-permissions-control]') ?? [])].find(
      (el) => el.offsetParent !== null,
    );
  return (
    <div ref={controls} className="relative flex min-w-0 shrink-0 items-center gap-0.5 @max-[400px]/composer:shrink">
      <PermissionAnnouncement announced={announced} planMode={menu.chat.planMode === true} />
      <PermissionSelect
        chat={menu.chat}
        control={menu.permissions}
        providerDefaults={menu.providerDefaults}
        className="@max-[400px]/composer:hidden"
      />
      <CombinedSelect {...menu} disabled={tuning.disabled} className="@min-[400px]/composer:hidden" />
      <TuningWarningDialog
        pending={tuning.tuningWarning.pending}
        contextTokens={tuning.contextTokens}
        suppressChecked={tuning.tuningWarning.suppressChecked}
        onSuppressChange={tuning.tuningWarning.setSuppressChecked}
        onConfirm={tuning.tuningWarning.confirm}
        onCancel={tuning.tuningWarning.cancel}
      />
      <UnattendedConfirmDialog
        confirm={unattended}
        returnFocus={() => (permissionSlider() ?? permissionsAnchor())?.focus()}
        anchor={permissionsAnchor}
      />
    </div>
  );
}

export function ComposerToolbar({
  variant = 'main',
  ref,
  context,
  actions,
}: {
  variant?: 'main' | 'side';
  ref?: Ref<ComposerToolbarHandle>;
  /** The context ring, placed right before the model (#625). */
  context?: ReactNode;
  /** The one Send or Stop button, at the right end. */
  actions?: ReactNode;
}) {
  const adapters = useAdapters();
  const tuning = useComposerTuning(adapters);
  const { chat, providerDefaults, setPermissionMode } = tuning;
  const extras = useChatExtras();
  const queuedCount = Object.values(extras?.queued ?? {}).filter((q) => q != null).length;
  const mode: ExecutionMode = chat ? currentPermission(chat, providerDefaults) : 'default';
  const unattended = useUnattendedGuard(chat?.id ?? null);
  const choosePermission = (next: ExecutionMode) => unattended.run(next, mode, () => setPermissionMode(next));
  const announced = usePermissionCycle(ref, chat, mode, setPermissionMode);
  const menu = chat
    ? menuProps({ tuning, chat, adapters, variant, queued: queuedCount, unattended, choosePermission })
    : null;

  return (
    <>
      {/* The model and permissions need a resolved chat; until then only the slots show. */}
      {menu && <LeadingGroup menu={menu} tuning={tuning} announced={announced} unattended={unattended} />}
      <TrailingGroup>
        {context}
        {menu && (
          <ProviderModelSelect
            {...menu}
            disabled={tuning.disabled}
            className="min-w-16 @max-[560px]/composer:max-w-[150px] @max-[400px]/composer:hidden"
          />
        )}
        {actions}
      </TrailingGroup>
    </>
  );
}
