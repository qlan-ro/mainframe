'use client';

/**
 * A draft's writes: they patch its in-memory config, and the daemon chat is created on first send.
 * Picking another provider loads that provider's draft; a later choice outranks a load still out.
 */
import { useCallback, useMemo, useRef } from 'react';
import type { AdapterInfo, EffortLevel, ExecutionMode, FeatureKey } from '@qlan-ro/mainframe-types';
import { patchDraftConfig, type DraftCfg } from '@/features/sessions/runtime/draft-config';
import { cancelDraftReplacement, reinitializeDraftAdapter } from '@/features/sessions/new-thread/initialize-draft';
import type { ModelPickOptions } from './use-tuning-setters';

export interface DraftSetterContext {
  adapters: AdapterInfo[];
  port: number | null;
  /** The local draft's id while there is no daemon chat yet. */
  draftId: string | null;
  draft: DraftCfg | null;
}

/** Loads another adapter's draft in place; a failure leaves the draft as it was. */
function loadDraft(args: Parameters<typeof reinitializeDraftAdapter>[0]): Promise<void> {
  return reinitializeDraftAdapter(args).then(
    () => undefined,
    (err: unknown) => console.warn('[composer/useComposerTuning] setAdapter draft initialization failed', { err }),
  );
}

export function useDraftSetters({ adapters, port, draftId, draft }: DraftSetterContext) {
  /** Drafts with an adapter still loading: a later choice outranks it. */
  const loading = useRef(new Map<string, object>());
  /** A tuning choice on the draft's own adapter makes a load still out lose, so it cannot overwrite the choice. */
  const settleDraft = useCallback((id: string) => {
    if (loading.current.delete(id)) cancelDraftReplacement(id);
  }, []);
  const patchDraft = useCallback(
    (patch: Partial<DraftCfg>) => {
      if (!draftId) return;
      settleDraft(draftId);
      patchDraftConfig(draftId, patch);
    },
    [draftId, settleDraft],
  );

  const setAdapter = useCallback(
    (id: string, model?: string, effort?: EffortLevel): Promise<void> => {
      if (!draftId || !draft || port == null) return Promise.resolve();
      const choice = model ? (effort ? { model, effort } : { model }) : undefined;
      if (id === draft.adapterId) {
        if (choice) patchDraft(choice);
        else settleDraft(draftId);
        return Promise.resolve();
      }
      const token = {};
      loading.current.set(draftId, token);
      const args = { localId: draftId, projectId: draft.projectId, port, defaultAdapterId: null, adapters };
      return loadDraft({ ...args, adapterId: id, choice }).finally(() => {
        if (loading.current.get(draftId) === token) loading.current.delete(draftId);
      });
    },
    [adapters, draft, draftId, port, patchDraft, settleDraft],
  );

  return useMemo(
    () => ({
      setEffort: (effort: EffortLevel | null) => patchDraft({ effort }),
      setFeature: (key: FeatureKey, on: boolean) => patchDraft({ [key]: on }),
      setModel: (model: string, { effort }: ModelPickOptions = {}) =>
        patchDraft(effort ? { model, effort } : { model }),
      setAdapter,
      setPermissionMode: (mode: ExecutionMode) => {
        if (draftId) patchDraftConfig(draftId, { permissionMode: mode });
      },
    }),
    [draftId, patchDraft, setAdapter],
  );
}
