/**
 * The model and permissions of a new session that has no project yet. They show what the draft will start
 * with, and `initializeDraft` takes what was picked here once a project is chosen.
 */
import { useMemo } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { create } from 'zustand';
import type { AdapterInfo } from '@qlan-ro/mainframe-types';
import { useAdaptersStore } from '@/store/adapters';
import { useSettingsStore } from '@/store/settings';
import { rememberPicks, useDraftConfigStore, type DraftCfg } from '../runtime/draft-config';
import { useRunOnHandoff } from '../run-on/run-on-handoff';
import { resolveDefaultAdapterId } from './default-adapter';
import { resolveDraftDefaults, supportedDraft } from './resolve-draft-defaults';

export type UnplacedChoice = Partial<
  Pick<
    DraftCfg,
    'picks' | 'adapterId' | 'model' | 'effort' | 'permissionMode' | 'fast' | 'ultracode' | 'adaptiveThinking'
  >
>;

const useChoices = create<{ byDraft: ReadonlyMap<string, UnplacedChoice> }>(() => ({ byDraft: new Map() }));

export const unplacedChoice = (localId: string): UnplacedChoice | undefined =>
  useChoices.getState().byDraft.get(localId);

export function forgetUnplacedChoice(localId: string): void {
  if (!unplacedChoice(localId)) return;
  const byDraft = new Map(useChoices.getState().byDraft);
  byDraft.delete(localId);
  useChoices.setState({ byDraft });
}

/** Another provider starts on its own model and effort; the permissions stay. */
export function chooseUnplaced(localId: string, choice: UnplacedChoice): void {
  const before = unplacedChoice(localId);
  const id =
    choice.adapterId ??
    before?.adapterId ??
    resolveDefaultAdapterId(
      useSettingsStore.getState().general.defaultAdapterId,
      Object.values(useAdaptersStore.getState().byId),
    );
  const kept =
    choice.adapterId && id !== before?.adapterId
      ? { ...before?.picks?.providers?.[id], ...(before?.permissionMode && { permissionMode: before.permissionMode }) }
      : before;
  const picks = rememberPicks(choice.picks ?? before?.picks, id, choice);
  useChoices.setState((s) => ({
    byDraft: new Map(s.byDraft).set(localId, { ...kept, adapterId: id, ...choice, ...picks }),
  }));
}

/** A new session that waits for its project. Run on asks for the project itself. */
export function useIsUnplaced(localId: string | null | undefined): boolean {
  const status = useAuiState((s) => s.threadListItem?.status);
  const placed = useDraftConfigStore((s) => (localId ? s.drafts.has(localId) : false));
  const runOn = useRunOnHandoff(localId ?? null) != null;
  return localId?.startsWith('__LOCALID_') === true && status === 'new' && !placed && !runOn;
}

export function useUnplacedDraft(localId: string | null, adapters: AdapterInfo[]): DraftCfg | undefined {
  const waiting = useIsUnplaced(localId);
  const choice = useChoices((s) => (localId ? s.byDraft.get(localId) : undefined));
  const defaultAdapterId = useSettingsStore((s) => s.general.defaultAdapterId);
  const providers = useSettingsStore((s) => s.providers);
  return useMemo(() => {
    if (!waiting) return undefined;
    const id = choice?.adapterId ?? resolveDefaultAdapterId(defaultAdapterId, adapters);
    const adapter = adapters.find((candidate) => candidate.id === id);
    if (!adapter?.models.length) return undefined;
    return supportedDraft(adapter, {
      ...resolveDraftDefaults(null, adapter, providers[id], null, choice?.model),
      ...choice,
      adapterId: id,
    });
  }, [waiting, choice, defaultAdapterId, adapters, providers]);
}
