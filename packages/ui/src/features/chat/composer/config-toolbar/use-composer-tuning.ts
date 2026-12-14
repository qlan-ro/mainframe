'use client';

import { useProviderSwitch, type ProviderSwitchRequest } from './use-provider-switch';
import { useSessionModel } from './use-session-model';

import { useAuiState } from '@assistant-ui/react';
import type { AdapterInfo, AdapterModel, Chat, EffortLevel, ExecutionMode, FeatureKey } from '@qlan-ro/mainframe-types';
import { useDraftConfig } from '@/features/sessions/runtime/draft-config';
import { useChatExtras } from '../../runtime/chat-extras';
import { synthesizeDraftChat } from './synthesize-draft-chat';
import { useProviderDefaults, useTuningDefaults, type InheritedTuning } from './use-provider-defaults';
import { useTuningSetters, type ModelPickOptions } from './use-tuning-setters';
import { useTuningWarning, type TuningWarningHook } from './use-tuning-warning';

// ---------------------------------------------------------------------------
// useAdapters — the shared store selector (seeded/kept fresh at the app root;
// see @/store/adapters + @/store/adapters-seed). Re-exported here so existing
// importers (SettingsSidebar, ProvidersPane) keep working.
// ---------------------------------------------------------------------------

export { useAdapters } from '@/store/adapters';

// Re-exported so the existing importers keep their path (see ./use-provider-defaults).
export { useProviderDefaults };

// ---------------------------------------------------------------------------
// useComposerTuning
// ---------------------------------------------------------------------------

export interface ComposerTuningHook {
  chat: Chat | null;
  adapter: AdapterInfo | null;
  model: AdapterModel | null;
  nextModel: AdapterModel | null;
  runningModel: AdapterModel | null;
  providerDefaults: InheritedTuning | undefined;
  /** Null gives the chat's choice up, so it inherits again. */
  setEffort: (effort: EffortLevel | null) => void;
  setFeature: (key: FeatureKey, on: boolean) => void;
  /** With `effort`, one change: the model first, then the effort once the model is in. */
  setModel: (model: string, options?: ModelPickOptions) => void;
  switchProvider: (request: ProviderSwitchRequest, onSettled?: () => void) => void;
  /** Before the first message: the provider, at `model` when given, else its starting model. */
  setAdapter: (adapterId: string, model?: string, effort?: EffortLevel) => Promise<void>;
  setPermissionMode: (mode: ExecutionMode) => void;
  /** True while bound to a `__LOCALID_*` draft with no daemon chat yet. */
  draftMode: boolean;
  disabled: boolean;
  /** True once the thread has any message — the trigger for the mid-session warning. */
  hasMessages: boolean;
  /** CLI-reported conversation size, null until the first usage report. */
  contextTokens: number | null;
  tuningWarning: TuningWarningHook;
}

/**
 * Resolves the current chat + its model from the adapter registry, then exposes
 * config mutators. Returns null values until the config is loaded.
 *
 * Live controls read the server's chat configuration.
 */
export function useComposerTuning(adapters: AdapterInfo[]): ComposerTuningHook {
  const extras = useChatExtras();
  const chatId = extras?.state.chatId ?? null;
  const port = extras?.port ?? null;
  const realChat = extras?.state.chatConfig ?? null;
  // The id every live-path PATCH must target. `chatConfig.id` is always the daemon's
  // own id — never the __LOCALID_* placeholder — so prefer it over `chatId` whenever
  // a real chat is known. This covers the controller's `chat.id.adopted` flip AND
  // guards the (should-be-impossible) gap where chatConfig has arrived but chatId
  // hasn't flipped yet: a live PATCH must never target a dead local id.
  const patchChatId = realChat?.id ?? chatId;

  // Draft mode: a brand-new __LOCALID_* thread has no daemon chat yet. Bind the
  // toolbar to a Chat synthesized from the in-memory draft and route every setter
  // to patchDraftConfig — the daemon chat is still created only on first send (D3).
  const isLocalDraft = chatId != null && chatId.startsWith('__LOCALID_') && realChat == null;
  const draft = useDraftConfig(isLocalDraft ? chatId : null);
  const draftMode = isLocalDraft && draft != null;
  const reconcileModelResponse = extras?.reconcileModelResponse;
  const switchProvider = useProviderSwitch(realChat, port, reconcileModelResponse);
  const chat: Chat | null = realChat ?? (chatId != null && draft != null ? synthesizeDraftChat(chatId, draft) : null);

  // Live run-state from the assistant-ui thread — stays accurate mid-run
  // (unlike the REST snapshot in `chat.isRunning` which is fetched once).
  const isRunning = useAuiState((s: { thread: { isRunning: boolean } }) => s.thread.isRunning);
  const hasMessages = useAuiState((s: { thread: { messages: readonly unknown[] } }) => s.thread.messages.length > 0);

  const catalog: AdapterInfo | null = chat != null ? (adapters.find((a) => a.id === chat.adapterId) ?? null) : null;

  const providerDefaults = useTuningDefaults(port, chat);
  const { adapter, model, nextModel, runningModel } = useSessionModel(
    port,
    catalog,
    chat,
    extras?.state,
    providerDefaults,
    draftMode ? draft : undefined,
  );

  const contextTokens = extras?.state.contextUsage?.totalTokens ?? null;
  const tuningWarning = useTuningWarning({ chat, model, providerDefaults, hasMessages, contextTokens });

  const setters = useTuningSetters({
    adapters,
    port,
    patchChatId,
    draftId: draftMode ? chatId : null,
    draft: draft ?? null,
    guard: tuningWarning.guard,
    reconcileModelResponse,
  });

  return {
    chat,
    adapter,
    model,
    nextModel,
    runningModel,
    providerDefaults,
    ...setters,
    switchProvider,
    draftMode,
    disabled: isRunning,
    hasMessages,
    contextTokens,
    tuningWarning,
  };
}
