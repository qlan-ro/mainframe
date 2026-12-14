'use client';

import { mfToast } from '@/lib/toast';
import { useProviderSwitch, type ProviderSwitchRequest } from './use-provider-switch';
import { useSessionModel } from './use-session-model';

import { useCallback, useMemo, useRef } from 'react';
import { useAuiState } from '@assistant-ui/react';
import {
  FEATURE_CONFIG_IDS,
  SESSION_CONFIG_IDS,
  type AdapterInfo,
  type AdapterModel,
  type Chat,
  type EffortLevel,
  type ExecutionMode,
  type FeatureKey,
  type SessionConfigValue,
} from '@qlan-ro/mainframe-types';
import { withSessionConfig } from '@qlan-ro/mainframe-client-core/sessions/session-config-view';
import { setChatConfig } from '@/lib/api/chats';
import { setSessionOption } from '@/lib/daemon/acp-session-config';
import { useDraftConfig, patchDraftConfig } from '@/features/sessions/runtime/draft-config';
import { reinitializeDraftAdapter } from '@/features/sessions/new-thread/initialize-draft';
import { useSettingsStore } from '@/store/settings';
import { supportsCliModel } from '@/lib/cli-model';
import { useChatExtras } from '../../runtime/chat-extras';
import { synthesizeDraftChat } from './synthesize-draft-chat';
import { useProviderDefaults, useTuningDefaults, type InheritedTuning } from './use-provider-defaults';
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
  runningModel: AdapterModel | null;
  providerDefaults: InheritedTuning | undefined;
  setEffort: (effort: EffortLevel) => void;
  setFeature: (key: FeatureKey, on: boolean) => void;
  setModel: (model: string, onSettled?: () => void) => boolean | void;
  switchProvider: (request: ProviderSwitchRequest, onSettled?: () => void) => void;
  setAdapter: (adapterId: string) => void;
  setPermissionMode: (mode: ExecutionMode) => void;
  /** True while bound to a `__LOCALID_*` draft with no daemon chat yet. */
  draftMode: boolean;
  /** True while the controls show the settings the chat's session lists. */
  live: boolean;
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
 * A live chat's controls show the settings its session lists, falling back to the chat record
 * until the session is set up on this window's connection.
 */
export function useComposerTuning(adapters: AdapterInfo[]): ComposerTuningHook {
  const extras = useChatExtras();
  const chatId = extras?.state.chatId ?? null;
  const port = extras?.port ?? null;
  // Live writes target `chatConfig.id`, the daemon's own id, never the thread's `__LOCALID_*` placeholder.
  const realChat = extras?.state.chatConfig ?? null;

  // Draft mode: a brand-new __LOCALID_* thread has no daemon chat yet. Bind the
  // toolbar to a Chat synthesized from the in-memory draft and route every setter
  // to patchDraftConfig — the daemon chat is still created only on first send (D3).
  const isLocalDraft = chatId != null && chatId.startsWith('__LOCALID_') && realChat == null;
  const draft = useDraftConfig(isLocalDraft ? chatId : null);
  const draftMode = isLocalDraft && draft != null;
  const adapterInitializations = useRef(new Set<string>());
  const reconcileModelResponse = extras?.reconcileModelResponse;
  const switchProvider = useProviderSwitch(realChat, port, reconcileModelResponse);
  const view = useSessionConfig(realChat);
  const liveChat = useMemo(() => (realChat && view ? withSessionConfig(realChat, view) : realChat), [realChat, view]);
  const chat: Chat | null = liveChat ?? (chatId != null && draft != null ? synthesizeDraftChat(chatId, draft) : null);
  // The record's lookups keep its session state; only the model they resolve follows the list.
  const recordChat = realChat && liveChat !== realChat ? { ...realChat, model: chat?.model } : chat;

  // Live run-state from the assistant-ui thread — stays accurate mid-run
  // (unlike the REST snapshot in `chat.isRunning` which is fetched once).
  const isRunning = useAuiState((s: { thread: { isRunning: boolean } }) => s.thread.isRunning);
  const hasMessages = useAuiState((s: { thread: { messages: readonly unknown[] } }) => s.thread.messages.length > 0);

  const catalog: AdapterInfo | null = chat != null ? (adapters.find((a) => a.id === chat.adapterId) ?? null) : null;

  const providerDefaults = useTuningDefaults(port, recordChat);
  const session = useSessionModel(
    port,
    catalog,
    recordChat,
    extras?.state,
    providerDefaults,
    draftMode ? draft : undefined,
  );
  const { adapter, model, runningModel } = withSessionCatalog(session, view);

  const contextTokens = extras?.state.contextUsage?.totalTokens ?? null;
  const tuningWarning = useTuningWarning({ chat, model, providerDefaults, hasMessages, contextTokens });
  const guard = tuningWarning.guard;

  // A live chat's settings go to its ACP session, and the toolbar shows the list it sends back.
  const setOption = useCallback(
    (configId: string, value: SessionConfigValue, label: string): Promise<undefined> => {
      if (realChat == null) return Promise.resolve(undefined);
      return setSessionOption(realChat.adapterId, realChat.id, configId, value).then(
        () => undefined,
        (err: unknown) => {
          console.warn(`[composer/useComposerTuning] ${label} failed`, { err });
          throw err;
        },
      );
    },
    [realChat],
  );

  const setEffort = useCallback(
    (effort: EffortLevel) => {
      if (draftMode && chatId) {
        patchDraftConfig(chatId, { effort });
        return;
      }
      guard({ kind: 'effort', to: effort }, () => {
        void setOption(SESSION_CONFIG_IDS.effort, effort, 'setEffort').catch(() => {});
      });
    },
    [draftMode, chatId, setOption, guard],
  );

  const setFeature = useCallback(
    (key: FeatureKey, on: boolean) => {
      if (draftMode && chatId) {
        patchDraftConfig(chatId, { [key]: on });
        return;
      }
      guard({ kind: 'feature', key, to: on }, () => {
        void setOption(FEATURE_CONFIG_IDS[key], on, `setFeature(${key})`).catch(() => {});
      });
    },
    [draftMode, chatId, setOption, guard],
  );

  const setModel = useCallback(
    (model: string, onSettled?: () => void) => {
      if (draftMode && chatId) {
        patchDraftConfig(chatId, { model });
        return;
      }
      return guard({ kind: 'model', to: model }, () => {
        const request = () => setOption(SESSION_CONFIG_IDS.model, model, 'setModel');
        // The reply lists options, not the chat record, so the reconciler reads the record again.
        void (realChat && reconcileModelResponse ? reconcileModelResponse(realChat.id, request) : request())
          .catch((err: unknown) =>
            mfToast.error('Could not switch model', { description: err instanceof Error ? err.message : String(err) }),
          )
          .finally(onSettled);
      });
    },
    [draftMode, chatId, realChat, reconcileModelResponse, setOption, guard],
  );
  const setAdapter = useCallback(
    (id: string) => {
      if (draftMode && chatId && draft && port != null) {
        if (adapterInitializations.current.has(id)) return;
        adapterInitializations.current.add(id);
        void reinitializeDraftAdapter({
          localId: chatId,
          projectId: draft.projectId,
          port,
          defaultAdapterId: null,
          adapters,
          adapterId: id,
        })
          .catch((err: unknown) =>
            console.warn('[composer/useComposerTuning] setAdapter draft initialization failed', { err }),
          )
          .finally(() => adapterInitializations.current.delete(id));
        return;
      }
      const target = adapters.find((candidate) => candidate.id === id);
      const configuredModel = useSettingsStore.getState().providers[id]?.defaultModel;
      const defaultModel = supportsCliModel(id)
        ? 'default'
        : (target?.models.find((candidate) => candidate.isDefault)?.id ?? 'default');
      const model = configuredModel && configuredModel !== 'default' ? configuredModel : defaultModel;
      if (port == null || realChat == null) return;
      // A session belongs to one provider's connection, so moving it to another stays on REST.
      void setChatConfig(port, realChat.id, { adapterId: id, model }).catch((err: unknown) =>
        console.warn('[composer/useComposerTuning] setAdapter failed', { err }),
      );
    },
    [adapters, draft, draftMode, chatId, realChat, port],
  );
  const setPermissionMode = useCallback(
    (mode: ExecutionMode) => {
      if (draftMode && chatId) {
        patchDraftConfig(chatId, { permissionMode: mode });
        return;
      }
      void setOption(SESSION_CONFIG_IDS.mode, mode, 'setPermissionMode').catch(() => {});
    },
    [draftMode, chatId, setOption],
  );
  return {
    chat,
    adapter,
    model,
    runningModel,
    providerDefaults,
    setEffort,
    setFeature,
    setModel,
    switchProvider,
    setAdapter,
    setPermissionMode,
    draftMode,
    live: view !== undefined,
    disabled: isRunning,
    hasMessages,
    contextTokens,
    tuningWarning,
  };
}
