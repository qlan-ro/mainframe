import { hasQuestions } from '@/features/editor/line-questions/line-questions-store';
import { scope } from '@/features/chat/outbox/scope';
import { getDraftConfig, type DraftCfg } from '@/features/sessions/runtime/draft-config';
import { useSyncExternalStore } from 'react';
import { useCloudAccount } from '@/features/cloud/account';
import { isWorkspace } from '@/lib/daemon/workspace';
import { onWorkersForgotten } from '@/lib/unsent-shelf';
import { create } from 'zustand';
import { getActiveDaemon, subscribeActiveDaemon } from '@/lib/daemon/active-daemon';

/** What was typed on some lines and is not in the message: a new comment, or an edit to one that is (same id). */
export interface PendingNote {
  id: string;
  filePath: string;
  startLine: number;
  endLine: number;
  lineContent: string;
  text: string;
  /** The file's text the lines were counted in, which tells later where they are. */
  source?: string;
}

interface PendingNotesState {
  bySession: Readonly<Record<string, readonly PendingNote[]>>;
  put: (session: string, note: PendingNote) => void;
  remove: (session: string, id: string) => void;
  removeBlank: (session: string, filePath: string) => void;
  clearThread: (threadId: string) => void;
}

const NO_NOTES: readonly PendingNote[] = [];

function noteKey(worker: string, account: string, thread?: string, project?: string, config?: DraftCfg) {
  return JSON.stringify([
    worker,
    thread,
    project,
    account,
    config?.boundProjectPath,
    config?.worktreePath,
    !!config?.pendingWorktree,
  ]);
}

export function useNoteKey(thread: string | undefined, project: string | undefined, config: DraftCfg | undefined) {
  const worker = useSyncExternalStore(subscribeActiveDaemon, getActiveDaemon).id;
  const account = useCloudAccount((s) => (isWorkspace(worker) ? (s.account?.profile.id ?? '') : ''));
  return noteKey(worker, account, thread, project, config);
}

export function noteSessionKey(
  thread: string | undefined,
  project: string | undefined,
  config = thread ? getDraftConfig(thread) : undefined,
) {
  const { worker, account } = scope('');
  return noteKey(worker, account, thread, project, config);
}

export function movePendingNotes(thread: string, from: DraftCfg, to?: DraftCfg) {
  const { worker, account } = scope('');
  const project = from.projectId ?? undefined;
  const before = noteKey(worker, account, thread, project, from);
  const after = noteKey(worker, account, thread, project, to);
  if (before === after) return;
  usePendingNotesStore.setState((s) => {
    const { [before]: notes, ...others } = s.bySession;
    if (!notes) return s;
    return { bySession: { ...others, [after]: [...(others[after] ?? []), ...notes] } };
  });
}

const parts = (key: string) => JSON.parse(key) as [string, string | null, string | null, string];
const isOf = (session: string, threadId: string): boolean => {
  const [worker, id, , account] = parts(session);
  return id === threadId && worker === getActiveDaemon().id && account === scope('').account;
};

export const usePendingNotesStore = create<PendingNotesState>((set) => {
  const update = (session: string, change: (notes: readonly PendingNote[]) => readonly PendingNote[]) =>
    set((s) => ({ bySession: { ...s.bySession, [session]: change(s.bySession[session] ?? NO_NOTES) } }));

  return {
    bySession: {},
    put: (session, note) =>
      update(session, (notes) =>
        notes.some(({ id }) => id === note.id)
          ? notes.map((kept) => (kept.id === note.id ? note : kept))
          : [...notes, note],
      ),
    remove: (session, id) => update(session, (notes) => notes.filter((note) => note.id !== id)),
    removeBlank: (session, filePath) =>
      update(session, (notes) =>
        notes.filter((note) => note.filePath !== filePath || note.text.trim() || hasQuestions(note.id)),
      ),
    clearThread: (threadId) =>
      set((s) => ({
        bySession: Object.fromEntries(Object.entries(s.bySession).filter(([key]) => !isOf(key, threadId))),
      })),
  };
});

export interface PendingGroup {
  project?: string;
  notes: readonly PendingNote[];
}

export function removePending(thread: string, groups: readonly PendingGroup[]) {
  const taken = new Set(groups.flatMap(({ notes }) => notes));
  if (!taken.size) return;
  usePendingNotesStore.setState(({ bySession }) => ({
    bySession: Object.fromEntries(
      Object.entries(bySession).map(([key, notes]) => [
        key,
        isOf(key, thread) ? notes.filter((note) => !taken.has(note)) : notes,
      ]),
    ),
  }));
}

export function unplacedNotes() {
  return Object.entries(usePendingNotesStore.getState().bySession).flatMap(([key, notes]) => {
    const [worker, thread, project] = parts(key);
    if (!thread || !isOf(key, thread)) return [];
    const cfg = getDraftConfig(thread);
    if (!cfg || cfg.projectId === project || key !== noteSessionKey(thread, project ?? undefined, cfg)) return [];
    const note = notes.find((n) => n.text.trim() && n.filePath);
    return note ? [{ worker, thread, file: note.filePath }] : [];
  });
}

export function pendingGroups(threadId: string, cfg = getDraftConfig(threadId)): PendingGroup[] {
  const groups: PendingGroup[] = [];
  for (const [key, values] of Object.entries(usePendingNotesStore.getState().bySession)) {
    if (!isOf(key, threadId)) continue;
    const project = parts(key)[2] ?? undefined;
    if (cfg && (project !== (cfg.projectId ?? undefined) || key !== noteSessionKey(threadId, project, cfg))) continue;
    const notes = values.filter(({ text }) => text.trim());
    if (notes.length) groups.push({ project, notes });
  }
  return groups;
}

export const typedNotesOf = (threadId: string) => pendingGroups(threadId).flatMap(({ notes }) => notes);
export const threadsWithTypedNotes = () =>
  Object.keys(usePendingNotesStore.getState().bySession).flatMap((key) => {
    const [worker, id] = parts(key);
    return worker === getActiveDaemon().id && id ? [id] : [];
  });

onWorkersForgotten((gone) =>
  usePendingNotesStore.setState((s) => ({
    bySession: Object.fromEntries(Object.entries(s.bySession).filter(([key]) => !gone(parts(key)[0]))),
  })),
);

export const usePendingNotes = (session: string): readonly PendingNote[] =>
  usePendingNotesStore((s) => s.bySession[session] ?? NO_NOTES);
