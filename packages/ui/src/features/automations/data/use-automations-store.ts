/**
 * Automations v2 data store — definitions/runs/interactions/catalog/
 * credentials, all fetched through an injected `AutomationsGateway`. Defaults
 * to the in-memory fixture gateway so every surface works with no live daemon
 * routes; `setGateway` swaps in the real `http-gateway.ts` at the entry-point
 * boundary.
 *
 * The library is a SCOPE-KEYED cache (`libraries`, see `library-cache.ts`):
 * the sidebar list and the body load `'all'`, and one project's entry never
 * evicts it. Read an entry
 * with `selectLibrary(scope)`; resolve one automation regardless of which scope
 * loaded it with `selectAutomationById(id)`. `loadInteractions` is separate
 * because the rail's pending badge is alive whether or not any library loads.
 */
import type { Chat } from '@qlan-ro/mainframe-types';
import { create } from 'zustand';
import { sameWorkerCheck } from '@/lib/daemon/active-daemon';
import type {
  ActionCatalogEntry,
  AutomationInteractionSummary,
  AutomationRunSummary,
  AutomationSummary,
} from '../contract';
import { createFixtureGateway } from '../fixtures/fixture-gateway';
import type { AutomationsGateway } from './gateway';
import { dropAnswers } from './kept-answers';
import {
  ALL_SCOPE,
  EMPTY_LIBRARY,
  findDefinitionInCache,
  findRunInCache,
  patchDefinitionInCache,
  patchRunInCache,
  removeDefinitionFromCache,
  scopeKeyOf,
  type LibraryCache,
  type LibraryEntry,
  type ScopeKey,
} from './library-cache';

/** One in-flight sequence per scope, so a stale response for scope A never lands over a fresh one for A. */
const librarySeqs = new Map<ScopeKey, number>();
let interactionsSeq = 0;

const TERMINAL_RUN_STATUSES: ReadonlySet<AutomationRunSummary['status']> = new Set([
  'succeeded',
  'failed',
  'cancelled',
]);

function isTerminalRunStatus(status: AutomationRunSummary['status']): boolean {
  return TERMINAL_RUN_STATUSES.has(status);
}

interface AutomationsState {
  gateway: AutomationsGateway;
  /** The project the open Automations modal is showing — the editor's save target and its project-scoped pickers read it too. `null` whenever the modal is closed, and while it is open when the user is on "All projects". */
  scopeProjectId: string | null;
  libraries: LibraryCache;
  /** Bumped by `patchRun` on every applied update — lets a run view refetch on every `automation.run.updated` for its run id, not just status changes (a run can emit one per step transition). */
  runRevisions: Record<string, number>;
  interactions: AutomationInteractionSummary[];
  /** The run of each agent session that waits for a permission or an answer, by chat id. */
  waitingAgents: Record<string, string>;
  catalog: ActionCatalogEntry[];
  credentials: string[];
  setGateway: (gateway: AutomationsGateway) => void;
  setScopeProjectId: (projectId: string | null) => void;
  /** Pending interactions only — the rail badge's load, and never the library's. */
  loadInteractions: () => Promise<void>;
  /** Fill one scope's entry: that scope's automations plus their runs, and the (scope-free) catalog and credential labels. */
  loadLibrary: (projectId: string | null) => Promise<void>;
  /**
   * Reads every automation again for its next run, without their run histories. A change made meanwhile wins.
   * After a load that failed it reads everything.
   */
  refreshDefinitions: () => Promise<void>;
  /** Turns one on or off. An answer that comes after a switch to another worker is dropped. */
  setEnabled: (id: string, enabled: boolean) => Promise<void>;
  /** Starts a run and answers with its id, or null when the app has moved to another worker meanwhile. */
  startRun: (id: string) => Promise<string | null>;
  patchDefinition: (definition: AutomationSummary) => void;
  removeDefinition: (id: string) => void;
  patchRun: (run: AutomationRunSummary) => void;
  addInteraction: (interaction: AutomationInteractionSummary) => void;
  resolveInteraction: (interactionId: string) => void;
  noteAgentChat: (chat: Chat) => void;
  addCredential: (label: string) => void;
  removeCredential: (label: string) => void;
}

function entryOf(libraries: LibraryCache, scope: ScopeKey): LibraryEntry {
  return libraries[scope] ?? EMPTY_LIBRARY;
}

async function fetchRuns(
  gateway: AutomationsGateway,
  definitions: AutomationSummary[],
): Promise<Pick<LibraryEntry, 'runs' | 'runsUnknown' | 'error'>> {
  const results = await Promise.allSettled(definitions.map((d) => gateway.listRuns(d.id)));
  const runs: AutomationRunSummary[] = [];
  const runsUnknown: string[] = [];
  let error: string | null = null;
  results.forEach((result, i) => {
    if (result.status === 'fulfilled') {
      runs.push(...result.value);
      return;
    }
    runsUnknown.push(definitions[i]!.id);
    error = result.reason instanceof Error ? result.reason.message : 'Failed to load run history';
  });
  runs.sort((a, b) => b.startedAt - a.startedAt);
  return { runs, runsUnknown, error };
}

/** What one worker told us. */
const EMPTY = {
  libraries: {},
  runRevisions: {},
  interactions: [],
  waitingAgents: {},
  catalog: [],
  credentials: [],
} satisfies Partial<AutomationsState>;

export const useAutomationsStore = create<AutomationsState>((set, get) => ({
  gateway: createFixtureGateway(),
  scopeProjectId: null,
  ...EMPTY,

  setGateway: (gateway) => set({ gateway }),
  setScopeProjectId: (scopeProjectId) => set({ scopeProjectId }),

  loadInteractions: async () => {
    const seqAtStart = ++interactionsSeq;
    try {
      const interactions = await get().gateway.listInteractions();
      if (seqAtStart !== interactionsSeq) return;
      dropAnswers((id) => !interactions.some((i) => i.id === id));
      set({ interactions });
    } catch (err) {
      // The badge is ambient — a failure here must not paint a library's
      // error screen, which belongs to the load the user asked for.
      console.warn('[automations/use-automations-store] failed to load pending interactions', err);
    }
  },

  loadLibrary: async (projectId) => {
    const scope = scopeKeyOf(projectId);
    const seqAtStart = (librarySeqs.get(scope) ?? 0) + 1;
    librarySeqs.set(scope, seqAtStart);
    const isCurrent = () => librarySeqs.get(scope) === seqAtStart;
    const patchEntry = (patch: Partial<LibraryEntry>) =>
      set((s) => ({ libraries: { ...s.libraries, [scope]: { ...entryOf(s.libraries, scope), ...patch } } }));
    const { gateway } = get();
    // The rows and the error of the last load stay on screen until this one answers.
    patchEntry({ loading: true });
    try {
      const [definitions, catalog, credentials] = await Promise.all([
        gateway.listAutomations(projectId),
        gateway.listActions(),
        gateway.listCredentialLabels(),
      ]);
      if (!isCurrent()) return;
      const history = await fetchRuns(gateway, definitions);
      if (!isCurrent()) return;
      set({ catalog, credentials });
      patchEntry({ definitions, ...history, loading: false, loadedAt: Date.now() });
    } catch (err) {
      if (!isCurrent()) return;
      patchEntry({ loading: false, error: err instanceof Error ? err.message : 'Failed to load automations' });
    }
  },

  refreshDefinitions: async () => {
    const { definitions, loading, loadedAt, error } = entryOf(get().libraries, ALL_SCOPE);
    if (loading) return;
    if (loadedAt == null || error != null) return get().loadLibrary(null);
    try {
      const fresh = await get().gateway.listAutomations(null);
      set((s) => {
        const entry = entryOf(s.libraries, ALL_SCOPE);
        if (entry.definitions !== definitions || entry.loading) return s;
        return { libraries: { ...s.libraries, [ALL_SCOPE]: { ...entry, definitions: fresh } } };
      });
    } catch (err) {
      console.warn('[automations/use-automations-store] failed to refresh the next runs', err);
    }
  },

  setEnabled: async (id, enabled) => {
    const here = sameWorkerCheck();
    const stored = await get().gateway.setEnabled(id, enabled);
    if (here()) get().patchDefinition(stored);
  },

  startRun: async (id) => {
    const here = sameWorkerCheck();
    const run = await get().gateway.startRun(id);
    if (!here()) return null;
    // Its own updates can land first, and this answer would undo a later status.
    if (!findRunInCache(get().libraries, run.id)) get().patchRun(run);
    return run.id;
  },

  patchDefinition: (definition) => set((s) => ({ libraries: patchDefinitionInCache(s.libraries, definition) })),

  removeDefinition: (id) => {
    dropAnswers((_, runId) => findRunInCache(get().libraries, runId)?.automationId === id);
    set((s) => ({ libraries: removeDefinitionFromCache(s.libraries, id) }));
  },

  patchRun: (run) => {
    if (isTerminalRunStatus(run.status)) dropAnswers((_, runId) => runId === run.id);
    set((s) => {
      const existing = findRunInCache(s.libraries, run.id);
      // A fast run's WS terminal event can land before the 202 startRun response
      // resolves; the stale `running` snapshot must not clobber it — nothing
      // later would ever un-stick the view.
      if (existing && isTerminalRunStatus(existing.status) && !isTerminalRunStatus(run.status)) return s;
      const libraries = patchRunInCache(s.libraries, run);
      if (libraries === s.libraries) return s;
      return { libraries, runRevisions: { ...s.runRevisions, [run.id]: (s.runRevisions[run.id] ?? 0) + 1 } };
    });
  },

  addInteraction: (interaction) =>
    set((s) =>
      s.interactions.some((i) => i.id === interaction.id) ? s : { interactions: [interaction, ...s.interactions] },
    ),

  resolveInteraction: (interactionId) => {
    dropAnswers((id) => id === interactionId);
    set((s) => ({ interactions: s.interactions.filter((i) => i.id !== interactionId) }));
  },

  noteAgentChat: ({ id, automationRunId, displayStatus }) =>
    set((s) => {
      const runId = displayStatus === 'waiting' && automationRunId ? automationRunId : undefined;
      if (s.waitingAgents[id] === runId) return s;
      const { [id]: _was, ...others } = s.waitingAgents;
      return { waitingAgents: runId ? { ...others, [id]: runId } : others };
    }),

  addCredential: (label) =>
    set((s) => (s.credentials.includes(label) ? s : { credentials: [...s.credentials, label] })),

  removeCredential: (label) => set((s) => ({ credentials: s.credentials.filter((c) => c !== label) })),
}));

/** Forgets the previous worker's automations, and what it still answers. */
export function resetAutomationsStore(): void {
  for (const [scope, seq] of librarySeqs) librarySeqs.set(scope, seq + 1);
  interactionsSeq++;
  useAutomationsStore.setState(EMPTY);
}

export const selectPendingInteractionCount = (s: AutomationsState): number => s.interactions.length;

/** One scope's entry — a stable reference while that scope is untouched. */
export const selectLibrary =
  (scope: ScopeKey) =>
  (s: AutomationsState): LibraryEntry =>
    entryOf(s.libraries, scope);

/** The open modal's entry: whatever project `scopeProjectId` names, `'all'` when it is null. */
export const selectModalLibrary = (s: AutomationsState): LibraryEntry =>
  entryOf(s.libraries, scopeKeyOf(s.scopeProjectId));

/** A run as any loaded scope holds it — the toast's "View run" lands here whatever the modal's scope is. */
export const selectRunById =
  (id: string | null) =>
  (s: AutomationsState): AutomationRunSummary | undefined =>
    id == null ? undefined : findRunInCache(s.libraries, id);

/** Resolves across every loaded scope — a row clicked under the sidebar's scope resolves in the modal whatever ITS scope is. */
export const selectAutomationById =
  (id: string | null) =>
  (s: AutomationsState): AutomationSummary | undefined =>
    id == null ? undefined : findDefinitionInCache(s.libraries, id);
