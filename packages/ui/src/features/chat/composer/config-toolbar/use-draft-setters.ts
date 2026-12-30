'use client';

/**
 * A draft's writes: they patch its in-memory config, and the daemon chat is created on first send.
 * Picking another provider loads that provider's draft; a later choice outranks a load still out.
 */
import { useCallback, useMemo, useState } from 'react';
import type { AdapterInfo, EffortLevel, ExecutionMode, FeatureKey } from '@qlan-ro/mainframe-types';
import { getDraftConfig, patchDraftConfig, type DraftCfg } from '@/features/sessions/runtime/draft-config';
import {
  cancelDraftReplacement,
  reinitializeDraftAdapter,
  type DraftChoice,
} from '@/features/sessions/new-thread/initialize-draft';
import { chooseUnplaced, type UnplacedChoice } from '@/features/sessions/new-thread/unplaced-draft';
import type { ModelPickOptions } from './use-tuning-setters';

export interface DraftSetterContext {
  adapters: AdapterInfo[];
  port: number | null;
  /** The local draft's id while there is no daemon chat yet. */
  draftId: string | null;
  draft: DraftCfg | null;
}

/** Before a project is chosen there is no draft yet, only what it will start with. */
function write(draftId: string, patch: UnplacedChoice) {
  if (getDraftConfig(draftId)) patchDraftConfig(draftId, patch);
  else chooseUnplaced(draftId, patch);
}

/** Loads another adapter's draft in place; a failure leaves the draft as it was. */
function loadDraft(args: Parameters<typeof reinitializeDraftAdapter>[0]): Promise<void> {
  return reinitializeDraftAdapter(args).then(
    () => undefined,
    (err: unknown) => console.warn('[composer/useComposerTuning] setAdapter draft initialization failed', { err }),
  );
}

interface DraftLoad {
  adapterId: string;
  choice: DraftChoice;
}

/** Drafts with an adapter still loading: a later choice outranks it. */
function createDraftLoads() {
  const loads = new Map<string, DraftLoad>();
  return {
    /** Another pick on the adapter already loading keeps the permission mode chosen for it. */
    begin(draftId: string, adapterId: string, pick: DraftChoice): DraftLoad {
      const before = loads.get(draftId);
      const permissionMode = before?.adapterId === adapterId ? before.choice.permissionMode : undefined;
      const load = { adapterId, choice: { ...pick, ...(permissionMode && { permissionMode }) } };
      loads.set(draftId, load);
      return load;
    },
    end(draftId: string, load: DraftLoad) {
      if (loads.get(draftId) === load) loads.delete(draftId);
    },
    /** A tuning choice on the draft's own adapter makes a load still out lose, so it cannot overwrite the choice. */
    settle(draftId: string) {
      if (loads.delete(draftId)) cancelDraftReplacement(draftId);
    },
    /** The loading adapter takes the mode too; one without Auto gets Interactive, as in a live provider switch. */
    choosePermission(draftId: string, mode: ExecutionMode, adapters: AdapterInfo[]) {
      const load = loads.get(draftId);
      if (!load) return;
      const target = adapters.find((adapter) => adapter.id === load.adapterId);
      load.choice.permissionMode = mode === 'auto' && !target?.capabilities.autoMode ? 'default' : mode;
    },
  };
}

export function useDraftSetters({ adapters, port, draftId, draft }: DraftSetterContext) {
  const [loads] = useState(createDraftLoads);
  const patchDraft = useCallback(
    (patch: UnplacedChoice) => {
      if (!draftId) return;
      loads.settle(draftId);
      write(draftId, patch);
    },
    [draftId, loads],
  );

  const setAdapter = useCallback(
    (id: string, model?: string, effort?: EffortLevel): Promise<void> => {
      if (!draftId || !draft || port == null) return Promise.resolve();
      const pick = model ? (effort ? { model, effort } : { model }) : undefined;
      if (id === draft.adapterId) {
        if (pick) patchDraft(pick);
        else loads.settle(draftId);
        return Promise.resolve();
      }
      if (!getDraftConfig(draftId)) {
        chooseUnplaced(draftId, { adapterId: id, ...pick });
        return Promise.resolve();
      }
      const load = loads.begin(draftId, id, pick ?? {});
      const args = { localId: draftId, projectId: draft.projectId, port, defaultAdapterId: null, adapters };
      return loadDraft({ ...args, ...load }).finally(() => loads.end(draftId, load));
    },
    [adapters, draft, draftId, loads, port, patchDraft],
  );

  return useMemo(
    () => ({
      setEffort: (effort: EffortLevel | null) => patchDraft({ effort }),
      setFeature: (key: FeatureKey, on: boolean) => patchDraft({ [key]: on }),
      setModel: (model: string, { effort }: ModelPickOptions = {}) =>
        patchDraft(effort ? { model, effort } : { model }),
      setAdapter,
      setPermissionMode: (mode: ExecutionMode) => {
        if (!draftId) return;
        loads.choosePermission(draftId, mode, adapters);
        write(draftId, { permissionMode: mode });
      },
    }),
    [adapters, draftId, loads, patchDraft, setAdapter],
  );
}
