'use client';

/**
 * The composer's writes. A draft patches its in-memory config; a live chat sets its ACP session's
 * options, through the tuning warning once it has messages. A model picked with an effort is one
 * change: one question, the model first, and the effort only once the session took the model.
 */
import { useCallback, useMemo, useRef } from 'react';
import {
  FEATURE_CONFIG_IDS,
  SESSION_CONFIG_IDS,
  type AdapterInfo,
  type Chat,
  type EffortLevel,
  type ExecutionMode,
  type FeatureKey,
  type SessionConfigValue,
} from '@qlan-ro/mainframe-types';
import { setChatConfig } from '@/lib/api/chats';
import { applySetupConfig, setSessionOption } from '@/lib/daemon/acp-session-config';
import type { DraftCfg } from '@/features/sessions/runtime/draft-config';
import { useSettingsStore } from '@/store/settings';
import { supportsCliModel } from '@/lib/cli-model';
import { FEATURE_LABELS } from '@/lib/model-tuning';
import { mfToast } from '@/lib/toast';
import type { TuningChangeRequest } from './tuning-warning';
import { useDraftSetters } from './use-draft-setters';

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));
const warn = (label: string, err: unknown) => console.warn(`[composer/useComposerTuning] ${label} failed`, { err });
/** ACP's value for an effort left to the provider. */
const PROVIDER_DEFAULT = 'default';

export interface ModelPickOptions {
  /** Sent with the model as one change. */
  effort?: EffortLevel;
  resetEffort?: boolean;
  /** The request goes out: straight away, or once the warning is confirmed. */
  onStart?: () => void;
  onSettled?: () => void;
}

export interface TuningSetterContext {
  adapters: AdapterInfo[];
  port: number | null;
  /** The daemon's chat: its writes go to its ACP session. */
  liveChat: Chat | null;
  /** The local draft's id while there is no daemon chat yet. */
  draftId: string | null;
  draft: DraftCfg | null;
  guard: (request: TuningChangeRequest, apply: () => void) => boolean;
  reconcileModelResponse?: (
    chatId: string,
    request: () => Promise<Chat | undefined>,
    onAccepted?: () => void,
  ) => Promise<void>;
}

type Reconcile = TuningSetterContext['reconcileModelResponse'];

/** The model a newly picked adapter starts on: Settings' choice, else the CLI's or the catalog's default. */
function startingModel(adapters: AdapterInfo[], id: string): string {
  const configured = useSettingsStore.getState().providers[id]?.defaultModel;
  if (configured && configured !== 'default') return configured;
  if (supportsCliModel(id)) return 'default';
  return adapters.find((candidate) => candidate.id === id)?.models.find((model) => model.isDefault)?.id ?? 'default';
}

/** A refused control goes back to its old value by itself; `title` says that the change did not happen. */
function sendOption(chat: Chat, configId: string, value: SessionConfigValue, label: string, title: string) {
  return setSessionOption(chat.adapterId, chat.id, configId, value).catch((err: unknown) => {
    warn(label, err);
    mfToast.error(title, { description: errorText(err) });
  });
}

const sendEffort = (chat: Chat, level: EffortLevel) =>
  setSessionOption(chat.adapterId, chat.id, SESSION_CONFIG_IDS.effort, level);

/** The effort that follows a model the session took; a refusal says the model changed without it. */
async function followWithEffort(effort: EffortLevel | undefined, send: (effort: EffortLevel) => Promise<unknown>) {
  if (effort === undefined) return;
  await send(effort).catch((err: unknown) =>
    mfToast.error('Model changed, but not its effort', { description: errorText(err) }),
  );
}

/**
 * The reply lists options, not the chat record, so the controller reads the record again. The effort
 * goes out as soon as the session takes the model, without waiting for that re-read.
 */
async function sendModel(
  chat: Chat,
  model: string,
  reconcile: Reconcile,
  effort?: EffortLevel,
  resetEffort?: boolean,
): Promise<void> {
  let accepted = false;
  let follow: Promise<void> = Promise.resolve();
  const request = () =>
    setSessionOption(chat.adapterId, chat.id, SESSION_CONFIG_IDS.model, model).then(() => {
      accepted = true;
      return undefined;
    });
  const onAccepted = () => {
    follow = resetEffort
      ? setSessionOption(chat.adapterId, chat.id, SESSION_CONFIG_IDS.effort, PROVIDER_DEFAULT)
          .then(() => {})
          .catch((err: unknown) => {
            mfToast.error('Model changed, but its effort didn’t reset', { description: errorText(err) });
          })
      : followWithEffort(effort, (level) => sendEffort(chat, level));
  };
  try {
    if (reconcile) await reconcile(chat.id, request, onAccepted);
    else await request().then(onAccepted);
  } catch (err) {
    warn('setModel', err);
    const title = accepted ? 'Model changed, but the session did not refresh' : 'Couldn’t switch the model';
    mfToast.error(title, { description: errorText(err) });
  }
  await follow;
}

/** Before the first message: a provider move stays on REST, since the session belongs to one provider's connection. */
async function moveProvider(port: number, chat: Chat, adapterId: string, model: string, effort?: EffortLevel) {
  const took = await setChatConfig(port, chat.id, { adapterId, model }).then(
    () => true,
    (err: unknown) => (warn('setAdapter', err), false),
  );
  if (!took) return;
  await followWithEffort(effort, (level) =>
    applySetupConfig(port, adapterId, chat.id, [[SESSION_CONFIG_IDS.effort, level]]),
  );
}

function usePendingChoice<T>(chatId?: string) {
  const pending = useRef<{ chatId?: string; value: T } | null>(null);
  return useMemo(
    () => ({
      read: () => (pending.current?.chatId === chatId ? pending.current?.value : undefined),
      track(value: T, request: Promise<unknown>) {
        const pick = { chatId, value };
        pending.current = pick;
        void request.finally(() => {
          if (pending.current === pick) pending.current = null;
        });
      },
    }),
    [chatId],
  );
}

function useModelSetter(chat: Chat | null, guard: TuningSetterContext['guard'], reconcileModelResponse: Reconcile) {
  return useCallback(
    (model: string, { effort, resetEffort, onStart, onSettled }: ModelPickOptions = {}) => {
      if (!chat) return;
      guard(effort ? { kind: 'both', model, effort } : { kind: 'model', to: model, resetEffort }, () => {
        onStart?.();
        void sendModel(chat, model, reconcileModelResponse, effort, resetEffort).finally(onSettled);
      });
    },
    [chat, guard, reconcileModelResponse],
  );
}

function useLiveSetters({ adapters, port, liveChat: chat, guard, reconcileModelResponse }: TuningSetterContext) {
  const permission = usePendingChoice<ExecutionMode>(chat?.id);
  const level = usePendingChoice<EffortLevel | null>(chat?.id);
  const setEffort = useCallback(
    (effort: EffortLevel | null) => {
      if (!chat) return;
      guard({ kind: 'effort', to: effort }, () => {
        const title = effort === null ? 'Couldn’t return to the default effort' : 'Couldn’t change the effort';
        level.track(
          effort,
          sendOption(chat, SESSION_CONFIG_IDS.effort, effort ?? PROVIDER_DEFAULT, 'setEffort', title),
        );
      });
    },
    [chat, guard, level],
  );

  const setModel = useModelSetter(chat, guard, reconcileModelResponse);

  return useMemo(
    () => ({
      pendingPermission: permission.read,
      pendingEffort: level.read,
      setEffort,
      setModel,
      setFeature: (key: FeatureKey, on: boolean) => {
        if (!chat) return;
        guard({ kind: 'feature', key, to: on }, () => {
          const title = `Couldn’t change ${FEATURE_LABELS[key].label}`;
          sendOption(chat, FEATURE_CONFIG_IDS[key], on, `setFeature(${key})`, title);
        });
      },
      setAdapter: (id: string, model?: string, effort?: EffortLevel): Promise<void> =>
        port == null || !chat
          ? Promise.resolve()
          : moveProvider(port, chat, id, model ?? startingModel(adapters, id), effort),
      setPermissionMode: (mode: ExecutionMode) => {
        if (!chat) return;
        permission.track(
          mode,
          sendOption(chat, SESSION_CONFIG_IDS.mode, mode, 'setPermissionMode', 'Couldn’t change the permission mode'),
        );
      },
    }),
    [adapters, chat, guard, port, setEffort, setModel, permission, level],
  );
}

export function useTuningSetters(ctx: TuningSetterContext) {
  const draft = useDraftSetters(ctx);
  const live = useLiveSetters(ctx);
  return ctx.draftId ? draft : live;
}
