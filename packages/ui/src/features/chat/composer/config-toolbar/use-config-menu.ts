/** What the model and permission controls show and do, in the message box and behind a bot's name. */
import type { AdapterInfo, Chat, ExecutionMode } from '@qlan-ro/mainframe-types';
import { supportsCliModel } from '@/lib/cli-model';
import { useChatExtras } from '../../runtime/chat-extras';
import type { ModelMenuProps, PermissionControl } from './model-picker/picker-props';
import { currentPermission, permissionDisplay } from './PermissionSelect';
import { providerSwitchBlockedReason } from './provider-switch';
import { useAdapters, useComposerTuning } from './use-composer-tuning';
import { useUnattendedGuard, type UnattendedGuard } from './use-unattended-confirm';

export type Tuning = ReturnType<typeof useComposerTuning>;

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
  const { mode, planning, requested, requestedPlanning } = permissionDisplay(chat);
  return {
    mode,
    planning,
    requested,
    requestedPlanning,
    adapterId: tuning.adapter?.id,
    autoAllowed: tuning.adapter?.capabilities.autoMode === true,
    asking: unattended.open,
    resendsSame: tuning.draftMode,
    sent: tuning.pendingPermission,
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
    showCurrentModel: supportsCliModel(chat.adapterId) && (chat.processState != null || tuning.disabled),
    locked: tuning.hasMessages,
    providerDefaults: tuning.providerDefaults,
    setAdapter: tuning.setAdapter,
    setModel: tuning.setModel,
    draftMode: tuning.draftMode,
    pendingEffort: tuning.pendingEffort,
    setEffort: tuning.setEffort,
    setFeature: tuning.setFeature,
    hideProviderSwitch: variant === 'side',
    switchBlockedReason: providerSwitchBlockedReason(chat, queued, fromName),
    onSwitchProvider: tuning.switchProvider,
    warning: tuning.tuningWarning,
    contextTokens: tuning.contextTokens,
    permissions: permissionControl(input),
  };
}

export function useConfigMenu(variant: 'main' | 'side') {
  const adapters = useAdapters();
  const tuning = useComposerTuning(adapters);
  const { chat, setPermissionMode } = tuning;
  const extras = useChatExtras();
  const queuedCount = Object.values(extras?.queued ?? {}).filter((q) => q != null).length;
  const mode: ExecutionMode = chat ? currentPermission(chat) : 'default';
  const unattended = useUnattendedGuard(chat?.id ?? null);
  const choosePermission = (next: ExecutionMode) => unattended.run(next, mode, () => setPermissionMode(next));
  const menu = chat
    ? menuProps({ tuning, chat, adapters, variant, queued: queuedCount, unattended, choosePermission })
    : null;
  return { tuning, menu, mode, unattended };
}
