/**
 * Draft-config side-channel for the native New-thread flow.
 *
 * A `__LOCALID_*` thread has no daemon chat yet; the project/adapter/model/tuning
 * the user picks (in the new-session picker / welcome flow, or live in the
 * composer toolbar before the first send) is stashed here keyed by the local
 * threadId, then read by the new-thread coordinator on first send to create
 * the chat with `session/new` (+ apply tuning).
 *
 * Reactive (zustand) so the composer toolbar re-renders when the user edits a
 * draft before sending. The imperative wrappers keep the synchronous get/set the
 * non-React coordinator relies on; `useDraftConfig` is the reactive read.
 */
import { protectDraft } from '@/features/chat/outbox/outbox';
import { create } from 'zustand';
import { pickedFolder, type DraftCfg as SessionDraft } from '@qlan-ro/mainframe-client-core/sessions/draft-config';

type TuningChoice = Pick<SessionDraft, 'model' | 'effort' | 'permissionMode'>;
type DraftPicks = {
  permissionMode?: SessionDraft['permissionMode'];
  providers?: Record<string, Pick<SessionDraft, 'model' | 'effort'>>;
};

export function rememberPicks(picks: DraftPicks | undefined, adapterId: string, choice: TuningChoice) {
  const { permissionMode, model, effort } = choice;
  if (permissionMode !== undefined) picks = { ...picks, permissionMode };
  if (model !== undefined || effort !== undefined) {
    const previous = picks?.providers?.[adapterId];
    const next = { ...previous, ...(model !== undefined && { model }), ...(effort !== undefined && { effort }) };
    picks = { ...picks, providers: { ...picks?.providers, [adapterId]: next } };
  }
  return picks ? { picks } : {};
}

export type DraftCfg = SessionDraft & {
  picks?: DraftPicks;
  taskKey?: `todo:${string}` | `issue:${string}:${string}` | `today:${string}`;
  /** `detail`: what kind of task it is. Its card says so at once when it is an `issue` on GitHub. */
  task?: { title: string; prompt: string; detail?: string; issue?: boolean };
};

/** Fixed once a session is made, so changing one asks for another session than an earlier attempt did. */
const FIXED = ['worktreePath', 'boundProjectPath', 'inputFolders', 'temporary'] as const;
const makesAnother = (before: DraftCfg, after: DraftCfg) =>
  FIXED.some((key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]));

const privateSlots = new Set<string>();
export function keepTemporary(id: string) {
  privateSlots.add(id);
  protectDraft(id);
}
export function endTemporary(id: string) {
  privateSlots.delete(id);
}
export function wasTemporary(id: string) {
  return privateSlots.has(id) || getDraftConfig(id)?.temporary === true;
}

interface DraftConfigState {
  readonly drafts: ReadonlyMap<string, DraftCfg>;
  setDraft: (localId: string, cfg: DraftCfg) => void;
  patchDraft: (localId: string, partial: Partial<DraftCfg>) => void;
  clearDraft: (localId: string) => void;
}

export const useDraftConfigStore = create<DraftConfigState>((set) => ({
  drafts: new Map<string, DraftCfg>(),
  setDraft: (localId, cfg) =>
    set((s) => {
      const next = new Map(s.drafts);
      if (privateSlots.delete(localId)) cfg = { ...cfg, temporary: true };
      if (cfg.temporary) protectDraft(localId);
      next.set(localId, cfg);
      return { drafts: next };
    }),
  patchDraft: (localId, partial) =>
    set((s) => {
      const existing = s.drafts.get(localId);
      if (!existing) return s; // only patch a draft that already exists
      const patched = { ...existing, ...partial, ...rememberPicks(existing.picks, existing.adapterId, partial) };
      if (patched.temporary && !existing.temporary) protectDraft(localId);
      // The CLI's model was read in the folder the draft leaves.
      if (pickedFolder(patched) !== pickedFolder(existing)) delete patched.cliModel;
      if (existing.requestId && existing.requestId === patched.requestId && makesAnother(existing, patched))
        patched.requestId = crypto.randomUUID();
      const next = new Map(s.drafts);
      next.set(localId, patched);
      return { drafts: next };
    }),
  clearDraft: (localId) =>
    set((s) => {
      if (!s.drafts.has(localId)) return s; // stable ref — no churn
      const next = new Map(s.drafts);
      next.delete(localId);
      return { drafts: next };
    }),
}));

// Imperative wrappers — the coordinator + picker call these synchronously.
export const setDraftConfig = (localId: string, cfg: DraftCfg): void =>
  useDraftConfigStore.getState().setDraft(localId, cfg);
export const getDraftConfig = (localId: string): DraftCfg | undefined =>
  useDraftConfigStore.getState().drafts.get(localId);
export const patchDraftConfig = (localId: string, partial: Partial<DraftCfg>): void =>
  useDraftConfigStore.getState().patchDraft(localId, partial);
export const clearDraftConfig = (localId: string): void => useDraftConfigStore.getState().clearDraft(localId);

/** Reactive read for the composer toolbar. Null id → undefined (no subscription churn). */
export function useDraftConfig(localId: string | null): DraftCfg | undefined {
  return useDraftConfigStore((s) => (localId ? s.drafts.get(localId) : undefined));
}
