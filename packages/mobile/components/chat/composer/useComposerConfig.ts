import { useCallback, useMemo, useReducer } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { EffortLevel, ExecutionMode, FeatureKey } from '@qlan-ro/mainframe-types';
import {
  withSessionCaps,
  withSessionConfig,
  withSessionModels,
} from '@qlan-ro/mainframe-client-core/sessions/session-config-view';
import { useChatsStore } from '../../../store/chats';
import { useAdaptersStore } from '../../../store/adapters';
import { useProviderSettingsStore } from '../../../store/provider-settings';
import { DRAFT_CHAT_ID, useDraftSessionStore } from '../../../store/draft-session';
import { useProviderSwitchSupport } from './useProviderSwitchSupport';
import { useTuningDefaults } from './useTuningDefaults';
import { useConfigSetters } from './useConfigSetters';
import { useSessionConfigView } from './useSessionConfigView';
import { providerSwitchBlockedReason } from '../../../lib/chat-segments';
import { displayEffort, effectiveFeature, visibleFeatures } from '../../../lib/model-tuning';
import {
  buildProviders,
  newSessionSettings,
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
  const view = useSessionConfigView(chatId, isDraft ? undefined : realChat?.adapterId);
  const liveChat = useMemo(() => (realChat && view ? withSessionConfig(realChat, view) : realChat), [realChat, view]);
  const adapters = useAdaptersStore((s) => s.adapters);
  const allSettings = useProviderSettingsStore((s) => s.settings);

  const providers = useMemo(() => {
    const own = realChat?.adapterId;
    return buildProviders(view ? adapters.map((a) => (a.id === own ? withSessionModels(a, view) : a)) : adapters);
  }, [adapters, view, realChat?.adapterId]);
  const saved = draftChat.adapterId ? allSettings[draftChat.adapterId] : undefined;
  const shownDraft = useMemo(() => newSessionSettings(draftChat, providers, saved), [draftChat, providers, saved]);
  const chat = isDraft ? shownDraft : liveChat;
  const hasHistory =
    !isDraft && (activity.hasMessages || (chat?.totalTokensInput ?? 0) + (chat?.totalTokensOutput ?? 0) > 0);
  const switchSupported = useProviderSwitchSupport(chatId, hasHistory && providers.length > 1);

  const adapterId = chat?.adapterId;
  const modelId = chat?.model;
  // The optimistic model is in the store before the session runs it, so its defaults are read again once it does.
  const [modelSwitches, acknowledgeModel] = useReducer((n: number) => n + 1, 0);
  // The record's lookups keep its session state; only the model they resolve follows the list.
  const recordChat = useMemo(
    () => (realChat && view ? { ...realChat, model: liveChat?.model } : chat),
    [realChat, view, liveChat, chat],
  );
  const providerDefaults = useTuningDefaults(
    recordChat,
    (isDraft ? draftProjectId : realChat?.projectId) ?? undefined,
    modelSwitches,
  );

  const match = useMemo(
    () =>
      resolveModel(providers, adapterId, modelId, providerDefaults?.defaultModel, providerDefaults?.configuredModel),
    [providers, adapterId, modelId, providerDefaults?.defaultModel, providerDefaults?.configuredModel],
  );

  const provider = match?.provider ?? providers.find((p) => p.id === adapterId);
  const model = useMemo(
    () => (match?.model && view ? withSessionCaps(match.model, view) : match?.model),
    [match, view],
  );
  const supportedEfforts = model?.supportedEfforts ?? [];

  // Mirrors the daemon resolver, including the ultracode lock.
  const effortDisplay = displayEffort(chat ?? {}, model ?? { id: '', label: '' }, providerDefaults);
  // A session lists efforts only for the model it runs.
  const modelKnown = view
    ? view.effort !== undefined
    : supportedEfforts.length > 0 && providerDefaults?.configuredModel !== null;
  const effort = chat?.sessionEffort || modelKnown ? effortDisplay.value : null;

  const permissionMode = (chat?.permissionMode ?? 'default') as ExecutionMode;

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

  const setters = useConfigSetters({
    chatId,
    isDraft,
    chat,
    realChat,
    live: view !== undefined,
    providers,
    provider,
    allSettings,
    acknowledgeModel,
  });

  const switchBlocked = switchSupported
    ? providerSwitchBlockedReason(realChat, activity, provider?.name ?? chat?.adapterId ?? 'The current provider')
    : null;

  const reported = isDraft ? undefined : chat?.effectivePermissionMode;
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
    ...setters,
  };
}
