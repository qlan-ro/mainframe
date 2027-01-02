import type { AdapterInfo, AdapterModel, Chat, EffortLevel, ExecutionMode, FeatureKey } from '@qlan-ro/mainframe-types';
import type { TuningDefaults } from '@/lib/model-tuning';
import type { TuningWarningHook } from '../use-tuning-warning';
import type { ModelPickOptions } from '../use-tuning-setters';
import type { ProviderSwitchRequest } from '../use-provider-switch';

/** The permission mode as asked for and as reported, and how to change it. */
export interface PermissionControl {
  adapterId?: string;
  requested: ExecutionMode;
  requestedPlanning: boolean;
  /** What the session reports running as. */
  mode: ExecutionMode;
  planning: boolean;
  autoAllowed: boolean;
  /** The Unattended question is open. */
  asking: boolean;
  /** Picking the shown mode counts as a choice: a draft's next provider would otherwise bring its own. */
  resendsSame: boolean;
  sent?: () => ExecutionMode | undefined;
  onSelect: (mode: ExecutionMode) => void;
}

export interface ModelMenuProps {
  chat: Chat;
  adapters: AdapterInfo[];
  /** The resolved active adapter (chat's adapter, else default). */
  adapter: AdapterInfo | null;
  model: AdapterModel | null;
  /** The model the next prompt goes out with; `model` when the same. */
  nextModel?: AdapterModel | null;
  /** What the provider last reported running. */
  runningModel?: AdapterModel | null;
  showCurrentModel?: boolean;
  /** True once the chat has messages: a provider tile then browses its catalog,
   *  and picking one of its models switches the chat in place. */
  locked: boolean;
  /** Why switching providers is unavailable right now, or null. */
  switchBlockedReason?: string | null;
  onSwitchProvider?: (request: ProviderSwitchRequest, onSettled?: () => void) => void;
  providerDefaults?: TuningDefaults;
  setAdapter: (adapterId: string, model?: string, effort?: EffortLevel) => Promise<void>;
  setModel: (model: string, options?: ModelPickOptions) => void;
  draftMode?: boolean;
  pendingEffort?: () => EffortLevel | null | undefined;
  setEffort: (effort: EffortLevel | null) => void;
  setFeature: (key: FeatureKey, on: boolean) => void;
  /** Hides the provider strip (side chats: the adapter is a copy of the parent's). */
  hideProviderSwitch?: boolean;
  /** A model, effort or option change waiting on the cache warning. */
  warning?: TuningWarningHook;
  contextTokens?: number | null;
  permissions: PermissionControl;
}

export interface ModelPickerProps extends Omit<ModelMenuProps, 'permissions'> {
  /** Absent in Settings, where no chat has any. */
  permissions?: PermissionControl;
  /** The narrow composer's chip: permissions sit in the menu, not behind the footer chip. */
  combined?: boolean;
  /** A turn is running: only the permissions can change. */
  modelLocked?: boolean;
  /** Says what a pick does while no model is in use, or one of `provider` is browsed; the chat's words by default. */
  note?: (provider?: string) => string;
  onClose: () => void;
}
