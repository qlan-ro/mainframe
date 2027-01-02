'use client';

import { useProviderSwitch, type ProviderSwitchRequest } from './use-provider-switch';
import { useSessionModel } from './use-session-model';

import { useMemo } from 'react';
import { useAuiState } from '@assistant-ui/react';
import type { AdapterInfo, AdapterModel, Chat, EffortLevel, ExecutionMode, FeatureKey } from '@qlan-ro/mainframe-types';
import { withSessionConfig } from '@qlan-ro/mainframe-client-core/sessions/session-config-view';
import { useDraftConfig } from '@/features/sessions/runtime/draft-config';
import { useUnplacedDraft } from '@/features/sessions/new-thread/unplaced-draft';
import { useChatExtras } from '../../runtime/chat-extras';
import { synthesizeDraftChat } from './synthesize-draft-chat';
import { useProviderDefaults, useTuningDefaults, type InheritedTuning } from './use-provider-defaults';
import { useTuningSetters, type ModelPickOptions } from './use-tuning-setters';
import { useTuningWarning, type TuningWarningHook } from './use-tuning-warning';
import { useSessionConfig, withSessionCatalog } from './use-session-config';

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
  pendingPermission?: () => ExecutionMode | undefined;
  pendingEffort?: () => EffortLevel | null | undefined;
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
 * The chat the toolbar binds to. A brand-new `__LOCALID_*` thread has no daemon chat yet, so it binds
 * to a Chat synthesized from the in-memory draft; the daemon chat is still created only on first send.
 * A live chat shows the settings its session lists, falling back to the record until the session is set up.
 */
function useBoundChat(adapters: AdapterInfo[]) {
  const extras = useChatExtras();
  const chatId = extras?.state.chatId ?? null;
  // Live writes target `chatConfig.id`, the daemon's own id, never the thread's `__LOCALID_*` placeholder.
  const realChat = extras?.state.chatConfig ?? null;
  const isLocalDraft = chatId != null && chatId.startsWith('__LOCALID_') && realChat == null;
  const placed = useDraftConfig(isLocalDraft ? chatId : null);
  const unplaced = useUnplacedDraft(isLocalDraft ? chatId : null, adapters);
  const draft = placed ?? unplaced;
  const view = useSessionConfig(realChat);
  const liveChat = useMemo(() => (realChat && view ? withSessionConfig(realChat, view) : realChat), [realChat, view]);
  const chat: Chat | null = liveChat ?? (chatId != null && draft != null ? synthesizeDraftChat(chatId, draft) : null);
  // The record's lookups keep its session state; only the model they resolve follows the list.
  const recordChat = realChat && liveChat !== realChat ? { ...realChat, model: chat?.model } : chat;
  return { extras, chatId, realChat, draft, draftMode: isLocalDraft && draft != null, view, chat, recordChat };
}

/** Resolves the bound chat and its model from the adapter registry, then exposes its config mutators. */
export function useComposerTuning(adapters: AdapterInfo[]): ComposerTuningHook {
  const { extras, chatId, realChat, draft, draftMode, view, chat, recordChat } = useBoundChat(adapters);
  const port = extras?.port ?? null;
  const reconcileModelResponse = extras?.reconcileModelResponse;
  const switchProvider = useProviderSwitch(realChat, port, reconcileModelResponse);

  // Live run-state from the assistant-ui thread: `chat.isRunning` is a REST snapshot fetched once.
  const isRunning = useAuiState((s: { thread: { isRunning: boolean } }) => s.thread.isRunning);
  const hasMessages = useAuiState((s: { thread: { messages: readonly unknown[] } }) => s.thread.messages.length > 0);

  const catalog: AdapterInfo | null = chat != null ? (adapters.find((a) => a.id === chat.adapterId) ?? null) : null;
  const providerDefaults = useTuningDefaults(port, recordChat);
  const draftCfg = draftMode ? draft : undefined;
  const session = useSessionModel(port, catalog, recordChat, extras?.state, providerDefaults, draftCfg);
  const { adapter, model, nextModel, runningModel } = withSessionCatalog(session, view);

  const contextTokens = extras?.state.contextUsage?.totalTokens ?? null;
  const tuningWarning = useTuningWarning({ chat, model, providerDefaults, hasMessages, contextTokens });
  const setters = useTuningSetters({
    adapters,
    port,
    liveChat: realChat,
    draftId: draftMode ? chatId : null,
    draft: draft ?? null,
    guard: tuningWarning.guard,
    reconcileModelResponse,
  });

  return {
    // The daemon gives a chat created without a mode the provider's default.
    chat: draftMode && chat ? { ...chat, permissionMode: chat.permissionMode ?? providerDefaults?.defaultMode } : chat,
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
