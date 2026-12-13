import { useCallback, useMemo, useReducer } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  FEATURE_CONFIG_IDS,
  SESSION_CONFIG_IDS,
  type Chat,
  type EffortLevel,
  type ExecutionMode,
  type FeatureKey,
  type SessionConfigValue,
} from '@qlan-ro/mainframe-types';
import { useChatsStore } from '../../../store/chats';
import { useAdaptersStore } from '../../../store/adapters';
import { useProviderSettingsStore } from '../../../store/provider-settings';
import { DRAFT_CHAT_ID, useDraftSessionStore } from '../../../store/draft-session';
import { patchChatConfig } from './config-api';
import { setChatOption } from '../../../lib/acp-session-config';
import { useProviderSwitchSupport } from './useProviderSwitchSupport';
import { useTuningDefaults } from './useTuningDefaults';
import { providerSwitchBlockedReason } from '../../../lib/chat-segments';
import { switchProviderWithConfirm } from '../../../lib/switch-provider';
import { displayEffort, effectiveFeature, visibleFeatures } from '../../../lib/model-tuning';
import {
  buildProviders,
  resolveModel,
  permDef,
  EFFORT_LABELS,
  FALLBACK_ADAPTER_COLOR,
  type CatalogModel,
  type CatalogProvider,
  type PermModeDef,
} from './config-data';

/** Null while the effort the chat inherits is unknown. */
export interface ModelEffort {
  value: EffortLevel | null;
  label: string | null;
  locked: boolean;
}

export interface ComposerFeature {
  key: FeatureKey;
  label: string;
  note: string;
  on: boolean;
}

export interface ComposerConfig {
  providers: CatalogProvider[];
  /** The effective provider id (chat override or resolved default) the sheet highlights. */
  resolvedAdapterId: string | undefined;
  providerColor: string;
  modelId: string | undefined;
  /** The effective model id (chat override or resolved default) the sheet highlights. */
  resolvedModelId: string | undefined;
  modelLabel: string;
  effort: EffortLevel | null;
  effortLabel: string | null;
  effortLocked: boolean;
  supportedEfforts: EffortLevel[];
  /** Effort a given model row would resolve to (chat effort clamped to that model). */
  effortForModel: (model: CatalogModel) => ModelEffort | null;
  permissionMode: ExecutionMode;
  perm: PermModeDef;
  effectivePermissionLabel?: string;
  requestedPermissionLabel?: string;
  autoMode?: boolean;
  planMode: boolean;
  planSupported: boolean;
  features: ComposerFeature[];
  /** The provider tabs are inert: the chat has history and the daemon cannot switch in place, or a switch is refused right now. */
  providerLocked: boolean;
  /** Why the tabs are inert when the daemon could switch; null falls back to the "start a new session" copy. */
  providerLockNote: string | null;
  /** The chat has history and can continue on another provider: tabs browse, picking a model there switches. */
  providerSwitchable: boolean;
  setModel: (providerId: string, modelId: string) => void;
  /** Switch provider and land on that provider's default model. */
  setProvider: (providerId: string) => void;
  /** Continue a chat that has history on another provider (confirms first). */
  switchProvider: (providerId: string, modelId: string) => void;
  setEffort: (effort: EffortLevel) => void;
  setPermission: (mode: ExecutionMode) => void;
  setFeature: (key: FeatureKey, on: boolean) => void;
  togglePlan: () => void;
}

export function useComposerConfig(
  chatId: string,
  activity: { queuedCount: number; running: boolean; hasMessages?: boolean } = { queuedCount: 0, running: false },
): ComposerConfig {
  // A draft session holds its pre-send config locally; writes stay off the daemon
  // until the first send creates the chat and seeds it (see persistDraftConfig).
  const isDraft = chatId === DRAFT_CHAT_ID;
  const realChat = useChatsStore(useShallow((s) => s.chats.find((c) => c.id === chatId)));
  const draftChat = useDraftSessionStore((s) => s.config);
  const draftProjectId = useDraftSessionStore((s) => s.projectId);
  const chat = isDraft ? draftChat : realChat;
  const adapters = useAdaptersStore((s) => s.adapters);
  const allSettings = useProviderSettingsStore((s) => s.settings);

  const providers = useMemo(() => buildProviders(adapters), [adapters]);
  const hasHistory =
    !isDraft && (activity.hasMessages || (chat?.totalTokensInput ?? 0) + (chat?.totalTokensOutput ?? 0) > 0);
  const switchSupported = useProviderSwitchSupport(chatId, hasHistory && providers.length > 1);

  const adapterId = chat?.adapterId;
  const modelId = chat?.model;
  // The optimistic model is in the store before the session runs it, so its defaults are read again once it does.
  const [modelSwitches, acknowledgeModel] = useReducer((n: number) => n + 1, 0);
  const providerDefaults = useTuningDefaults(
    chat,
    (isDraft ? draftProjectId : realChat?.projectId) ?? undefined,
    modelSwitches,
  );

  const match = useMemo(
    () =>
      resolveModel(providers, adapterId, modelId, providerDefaults?.defaultModel, providerDefaults?.configuredModel),
    [providers, adapterId, modelId, providerDefaults?.defaultModel, providerDefaults?.configuredModel],
  );

  const provider = match?.provider ?? providers.find((p) => p.id === adapterId);
  const model = match?.model;
  const supportedEfforts = model?.supportedEfforts ?? [];

  // Mirrors the daemon resolver, including the ultracode lock.
  const effortDisplay = displayEffort(chat ?? {}, model ?? { id: '', label: '' }, providerDefaults);
  const modelKnown = supportedEfforts.length > 0 && providerDefaults?.configuredModel !== null;
  const effort = chat?.sessionEffort || modelKnown ? effortDisplay.value : null;

  const permissionMode = (chat?.permissionMode ?? providerDefaults?.defaultMode ?? 'default') as ExecutionMode;

  const features: ComposerFeature[] = useMemo(() => {
    if (!model) return [];
    return visibleFeatures(model).map((f) => ({
      key: f.key,
      label: f.label,
      note: f.note,
      on: effectiveFeature(chat ?? {}, providerDefaults, f.key),
    }));
  }, [model, chat, providerDefaults]);

  const effortForModel = useCallback(
    (m: CatalogModel): ModelEffort | null => {
      const current = m.id === model?.id;
      if (current ? !modelKnown : m.supportedEfforts.length === 0) return null;
      const d = displayEffort(current ? (chat ?? {}) : { ...chat, sessionEffort: undefined }, m, providerDefaults);
      return { value: d.value, label: d.value && EFFORT_LABELS[d.value], locked: d.locked };
    },
    [chat, model?.id, modelKnown, providerDefaults],
  );

  const update = useCallback(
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

  // One setting to the live chat's ACP session; a refusal puts `revert` back and resolves false.
  const send = useCallback(
    (configId: string, value: SessionConfigValue, revert: Partial<Chat>, label: string) => {
      if (!realChat) return Promise.resolve(false);
      return setChatOption(realChat, configId, value).then(
        () => true,
        (err: unknown) => {
          console.warn(`[composer] ${label} failed:`, err);
          update(revert);
          return false;
        },
      );
    },
    [realChat, update],
  );

  const setModel = useCallback(
    (providerId: string, nextModelId: string) => {
      const prev = { adapterId: chat?.adapterId, model: chat?.model };
      update({ adapterId: providerId, model: nextModelId });
      if (isDraft) return;
      if (realChat && providerId === realChat.adapterId) {
        void send(SESSION_CONFIG_IDS.model, nextModelId, prev, 'setModel').then((ok) => ok && acknowledgeModel());
        return;
      }
      patchChatConfig(chatId, { adapterId: providerId, model: nextModelId }).then(acknowledgeModel, (err) => {
        console.warn('[composer] setModel failed:', err);
        update(prev);
      });
    },
    [isDraft, chat, realChat, chatId, update, send],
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

  const switchBlocked = switchSupported
    ? providerSwitchBlockedReason(realChat, activity, provider?.name ?? chat?.adapterId ?? 'The current provider')
    : null;

  const reported = isDraft ? undefined : realChat?.effectivePermissionMode;
  const requested = chat?.planMode ? 'plan' : permissionMode;
  const label = (mode: NonNullable<typeof reported>) => (mode === 'plan' ? 'Planning' : permDef(mode).label);

  return {
    providers,
    resolvedAdapterId: provider?.id,
    providerColor: provider?.color ?? FALLBACK_ADAPTER_COLOR,
    modelId,
    resolvedModelId: model?.id,
    modelLabel: model?.label ?? modelId ?? 'Default',
    effort,
    effortLabel: effort ? EFFORT_LABELS[effort] : null,
    effortLocked: effortDisplay.locked,
    supportedEfforts,
    effortForModel,
    permissionMode,
    perm: permDef(permissionMode),
    effectivePermissionLabel: reported ? label(reported) : undefined,
    requestedPermissionLabel: reported && reported !== requested ? label(requested) : undefined,
    autoMode: provider?.autoMode,
    planMode: !!chat?.planMode,
    planSupported: provider?.planMode ?? false,
    features,
    providerLocked: hasHistory && (!switchSupported || switchBlocked !== null),
    providerLockNote: switchBlocked,
    providerSwitchable: hasHistory && switchSupported && switchBlocked === null,
    setModel,
    setProvider,
    switchProvider,
    setEffort,
    setPermission,
    setFeature,
    togglePlan,
  };
}
