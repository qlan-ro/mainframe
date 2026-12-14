'use client';

/**
 * The composer's writes. A draft patches its in-memory config; a live chat PATCHes the daemon,
 * through the tuning warning once it has messages. A model picked with an effort is one change:
 * one question, the model first, and the effort only once the model is in.
 */
import { useCallback, useRef } from 'react';
import type {
  AdapterInfo,
  Chat,
  EffortLevel,
  ExecutionMode,
  FeatureKey,
  SessionTuning,
} from '@qlan-ro/mainframe-types';
import { setChatConfig, setChatTuning, type ChatConfigPatch } from '@/lib/api/chats';
import { patchDraftConfig, type DraftCfg } from '@/features/sessions/runtime/draft-config';
import { reinitializeDraftAdapter } from '@/features/sessions/new-thread/initialize-draft';
import { useSettingsStore } from '@/store/settings';
import { supportsCliModel } from '@/lib/cli-model';
import { mfToast } from '@/lib/toast';
import type { TuningChangeRequest } from './tuning-warning';

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

export interface ModelPickOptions {
  /** Sent with the model as one change. */
  effort?: EffortLevel;
  /** The request goes out: straight away, or once the warning is confirmed. */
  onStart?: () => void;
  onSettled?: () => void;
}

export interface TuningSetterContext {
  adapters: AdapterInfo[];
  port: number | null;
  patchChatId: string | null;
  /** The local draft's id while there is no daemon chat yet. */
  draftId: string | null;
  draft: DraftCfg | null;
  guard: (request: TuningChangeRequest, apply: () => void) => boolean;
  reconcileModelResponse?: (chatId: string, request: () => Promise<Chat | undefined>) => Promise<void>;
}

/** The model a newly picked adapter starts on: Settings' choice, else the CLI's or the catalog's default. */
function startingModel(adapters: AdapterInfo[], id: string): string {
  const configured = useSettingsStore.getState().providers[id]?.defaultModel;
  if (configured && configured !== 'default') return configured;
  if (supportsCliModel(id)) return 'default';
  return adapters.find((candidate) => candidate.id === id)?.models.find((model) => model.isDefault)?.id ?? 'default';
}

export function useTuningSetters(ctx: TuningSetterContext) {
  const { adapters, draft, port, patchChatId, draftId, guard, reconcileModelResponse } = ctx;
  const initializing = useRef(new Set<string>());

  const tune = useCallback(
    (tuning: SessionTuning, label: string) => {
      if (port == null || !patchChatId) return Promise.resolve(false);
      return setChatTuning(port, patchChatId, tuning).then(
        () => true,
        (err: unknown) => {
          console.warn(`[composer/useComposerTuning] ${label} failed`, { err });
          return false;
        },
      );
    },
    [port, patchChatId],
  );

  /** Resolves true once the daemon took the patch. */
  const patchConfig = useCallback(
    (patch: ChatConfigPatch, label: string): Promise<boolean> => {
      if (port == null || !patchChatId) return Promise.resolve(false);
      const request = () => setChatConfig(port, patchChatId, patch);
      const sent =
        label === 'setModel' && reconcileModelResponse ? reconcileModelResponse(patchChatId, request) : request();
      return Promise.resolve(sent).then(
        () => true,
        (err: unknown) => {
          console.warn(`[composer/useComposerTuning] ${label} failed`, { err });
          if (patch.model !== undefined) mfToast.error('Could not switch model', { description: errorText(err) });
          return false;
        },
      );
    },
    [patchChatId, port, reconcileModelResponse],
  );

  /** The effort that follows a model the daemon took; a refusal says the model changed without it. */
  const followWithEffort = useCallback(
    async (took: boolean, effort: EffortLevel | undefined) => {
      if (!took || effort === undefined || port == null || !patchChatId) return;
      await setChatTuning(port, patchChatId, { effort }).catch((err: unknown) =>
        mfToast.error('Model changed, but not its effort', { description: errorText(err) }),
      );
    },
    [port, patchChatId],
  );

  const setEffort = useCallback(
    (effort: EffortLevel | null) => {
      if (draftId) return patchDraftConfig(draftId, { effort });
      if (port == null || !patchChatId) return;
      guard({ kind: 'effort', to: effort }, () => void tune({ effort }, 'setEffort'));
    },
    [draftId, guard, tune, port, patchChatId],
  );

  const setFeature = useCallback(
    (key: FeatureKey, on: boolean) => {
      if (draftId) return patchDraftConfig(draftId, { [key]: on });
      if (port == null || !patchChatId) return;
      // Write ONLY the touched field — ultracode→xhigh coercion is a daemon resolver invariant.
      guard({ kind: 'feature', key, to: on }, () => void tune({ [key]: on }, `setFeature(${key})`));
    },
    [draftId, guard, tune, port, patchChatId],
  );

  const setModel = useCallback(
    (model: string, { effort, onStart, onSettled }: ModelPickOptions = {}) => {
      if (draftId) return patchDraftConfig(draftId, effort ? { model, effort } : { model });
      const apply = () => {
        onStart?.();
        void patchConfig({ model }, 'setModel')
          .then((took) => followWithEffort(took, effort))
          .finally(onSettled);
      };
      guard(effort ? { kind: 'both', model, effort } : { kind: 'model', to: model }, apply);
    },
    [draftId, guard, patchConfig, followWithEffort],
  );

  const setAdapter = useCallback(
    (id: string, model?: string, effort?: EffortLevel): Promise<void> => {
      if (draftId && draft && port != null) {
        if (initializing.current.has(id)) return Promise.resolve();
        initializing.current.add(id);
        const args = { localId: draftId, projectId: draft.projectId, port, defaultAdapterId: null, adapters };
        return reinitializeDraftAdapter({ ...args, adapterId: id })
          .then(() => {
            if (model) patchDraftConfig(draftId, effort ? { model, effort } : { model });
          })
          .catch((err: unknown) =>
            console.warn('[composer/useComposerTuning] setAdapter draft initialization failed', { err }),
          )
          .finally(() => initializing.current.delete(id));
      }
      return patchConfig({ adapterId: id, model: model ?? startingModel(adapters, id) }, 'setAdapter').then((took) =>
        followWithEffort(took, effort),
      );
    },
    [adapters, draft, draftId, patchConfig, port, followWithEffort],
  );

  const setPermissionMode = useCallback(
    (mode: ExecutionMode) => {
      if (draftId) return patchDraftConfig(draftId, { permissionMode: mode });
      void patchConfig({ permissionMode: mode }, 'setPermissionMode');
    },
    [draftId, patchConfig],
  );

  return { setEffort, setFeature, setModel, setAdapter, setPermissionMode };
}
