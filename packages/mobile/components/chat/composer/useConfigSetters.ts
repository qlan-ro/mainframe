import { useCallback } from 'react';
import {
  FEATURE_CONFIG_IDS,
  SESSION_CONFIG_IDS,
  type Chat,
  type EffortLevel,
  type ExecutionMode,
  type FeatureKey,
  type ProviderConfig,
  type SessionConfigValue,
} from '@qlan-ro/mainframe-types';
import { useChatsStore } from '../../../store/chats';
import { useDraftSessionStore } from '../../../store/draft-session';
import { holdConfigValue, releaseConfigValue } from '../../../store/session-config';
import { setChatOption } from '../../../lib/acp-session-config';
import { switchProviderWithConfirm } from '../../../lib/switch-provider';
import { patchChatConfig } from './config-api';
import { resolveModel, type CatalogProvider } from './config-data';

export interface ConfigSetterContext {
  chatId: string;
  isDraft: boolean;
  /** What the controls show: the draft, or the chat with its session's list over it. */
  chat: Partial<Chat> | undefined;
  realChat: Chat | undefined;
  /** True while the page lists the chat's session settings. */
  live: boolean;
  providers: CatalogProvider[];
  provider: CatalogProvider | undefined;
  allSettings: Record<string, ProviderConfig>;
  /** Reads the model's defaults again once the session runs it. */
  acknowledgeModel: () => void;
}

/** Writes the draft or the chat record; while the session lists its settings, a change shows over that list instead. */
function useWrites({ chatId, isDraft, chat, realChat, live }: ConfigSetterContext) {
  const writeRecord = useCallback(
    (patch: Partial<Chat>) => {
      if (isDraft) {
        useDraftSessionStore.getState().update(patch);
        return;
      }
      if (!chat) return;
      useChatsStore.getState().updateChat({ ...patch, id: chatId });
    },
    [isDraft, chat, chatId],
  );
  const update = useCallback(
    (patch: Partial<Chat>) => {
      if (!live) writeRecord(patch);
    },
    [live, writeRecord],
  );

  // A refusal puts the shown value back and resolves false. The page's next list settles a held value.
  const send = useCallback(
    (configId: string, value: SessionConfigValue, revert: Partial<Chat>, label: string) => {
      if (!realChat) return Promise.resolve(false);
      if (live) holdConfigValue(chatId, configId, value);
      return setChatOption(realChat, configId, value).then(
        () => true,
        (err: unknown) => {
          console.warn(`[composer] ${label} failed:`, err);
          if (live) releaseConfigValue(chatId, configId, value);
          else writeRecord(revert);
          return false;
        },
      );
    },
    [realChat, live, chatId, writeRecord],
  );
  return { writeRecord, update, send };
}

function useModelSetters(context: ConfigSetterContext, writes: ReturnType<typeof useWrites>) {
  const { chatId, isDraft, chat, realChat, providers, provider, allSettings, acknowledgeModel } = context;
  const { writeRecord, update, send } = writes;
  const setModel = useCallback(
    (providerId: string, nextModelId: string) => {
      const prev = { adapterId: chat?.adapterId, model: chat?.model };
      const inPlace = realChat !== undefined && providerId === realChat.adapterId;
      // Another provider's session has no list here yet, so its switch is written to the record.
      const model = { adapterId: providerId, model: nextModelId };
      if (isDraft) {
        const target = providers.find((p) => p.id === providerId);
        const narrow = chat?.permissionMode === 'yolo' && target?.noUnattended;
        writeRecord(narrow ? { ...model, permissionMode: 'default' } : model);
        return;
      }
      (inPlace ? update : writeRecord)(model);
      if (inPlace) {
        void send(SESSION_CONFIG_IDS.model, nextModelId, prev, 'setModel').then((ok) => ok && acknowledgeModel());
        return;
      }
      patchChatConfig(chatId, { adapterId: providerId, model: nextModelId }).then(acknowledgeModel, (err) => {
        console.warn('[composer] setModel failed:', err);
        writeRecord(prev);
      });
    },
    [isDraft, chat, realChat, chatId, update, writeRecord, send, acknowledgeModel, providers],
  );
  const setProvider = useCallback(
    (providerId: string) => {
      if (providerId === provider?.id) return;
      const next = resolveModel(providers, providerId, undefined, allSettings[providerId]?.defaultModel);
      if (!next?.model) return;
      setModel(providerId, next.model.id);
    },
    [provider?.id, providers, allSettings, setModel],
  );
  const switchProvider = useCallback(
    (providerId: string, nextModelId: string) => {
      const from = providers.find((p) => p.id === chat?.adapterId);
      const to = providers.find((p) => p.id === providerId);
      void switchProviderWithConfirm({
        chatId,
        fromName: from?.name ?? chat?.adapterId ?? 'The current provider',
        toAdapterId: providerId,
        toName: to?.name ?? providerId,
        model: nextModelId,
      });
    },
    [providers, chat?.adapterId, chatId],
  );
  return { setModel, setProvider, switchProvider };
}

function useTuningSetters({ isDraft, chat }: ConfigSetterContext, { update, send }: ReturnType<typeof useWrites>) {
  const setEffort = useCallback(
    (next: EffortLevel) => {
      const prev = { effort: chat?.effort ?? null, sessionEffort: chat?.sessionEffort };
      update({ effort: next, ...(chat?.sessionEffort !== undefined && { sessionEffort: next }) });
      if (isDraft) return;
      void send(SESSION_CONFIG_IDS.effort, next, prev, 'setEffort');
    },
    [isDraft, chat, update, send],
  );
  const setPermission = useCallback(
    (mode: ExecutionMode) => {
      const prev = (chat?.permissionMode ?? 'default') as ExecutionMode;
      update({ permissionMode: mode });
      if (isDraft) return;
      void send(SESSION_CONFIG_IDS.mode, mode, { permissionMode: prev }, 'setPermission');
    },
    [isDraft, chat, update, send],
  );
  const setFeature = useCallback(
    (key: FeatureKey, on: boolean) => {
      const prev = chat?.[key] ?? null;
      update({ [key]: on });
      if (isDraft) return;
      void send(FEATURE_CONFIG_IDS[key], on, { [key]: prev }, `setFeature(${key})`);
    },
    [isDraft, chat, update, send],
  );
  const togglePlan = useCallback(() => {
    const next = !chat?.planMode;
    update({ planMode: next });
    if (isDraft) return;
    void send(SESSION_CONFIG_IDS.plan, next, { planMode: !next }, 'togglePlan');
  }, [isDraft, chat, update, send]);
  return { setEffort, setPermission, setFeature, togglePlan };
}

export function useConfigSetters(context: ConfigSetterContext) {
  const writes = useWrites(context);
  return { ...useModelSetters(context, writes), ...useTuningSetters(context, writes) };
}
