import { create } from 'zustand';
import { confirmArchivingWorktree } from '@/features/shared/confirm-unsaved-files';
import { getActiveDaemon, subscribeActiveDaemon } from '@/lib/daemon/active-daemon';

export interface ArchiveAnswer {
  deleteWorktree: boolean;
  /** The files the question named as going with the worktree. */
  changedCopies?: string[];
}
export type ArchiveChoice = ArchiveAnswer | 'cancel';

export interface PendingArchiveRequest {
  remoteId: string;
  worktreePath?: string;
  workerId?: string;
  title?: string;
  busy?: boolean;
}

interface ArchivePromptState {
  pending: PendingArchiveRequest | null;
  request: (pending: PendingArchiveRequest) => Promise<ArchiveChoice>;
  resolve: (choice: ArchiveChoice) => void;
}

let resolver: ((choice: ArchiveChoice) => void) | null = null;

export const useArchivePrompt = create<ArchivePromptState>((set, get) => ({
  pending: null,
  request: (pending) => {
    return new Promise<ArchiveChoice>((res) => {
      // One prompt at a time: a second request displaces the first. Resolve the
      // stranded resolver with 'cancel' so its caller abandons that archive
      // instead of hanging forever.
      const displaced = resolver;
      resolver = res;
      set({ pending });
      displaced?.('cancel');
    });
  },
  resolve: (choice) => {
    const r = resolver;
    if (!get().pending || !r) return;
    resolver = null;
    set({ pending: null });
    r(choice);
  },
}));

let askedOn: string | null = null;
subscribeActiveDaemon(({ id }) => {
  if (askedOn && askedOn !== id) useArchivePrompt.getState().resolve('cancel');
});

/** What the row calls. Resolves with the dialog's choice, or 'cancel' when the person keeps unsaved edits instead. */
export async function requestWorktreeArchiveChoice(
  remoteId: string,
  worktreePath: string | undefined,
  workerId?: string,
  title?: string,
  busy = false,
): Promise<ArchiveChoice> {
  askedOn = workerId ? null : getActiveDaemon().id;
  const choice = await useArchivePrompt.getState().request({ remoteId, worktreePath, workerId, title, busy });
  if (choice === 'cancel' || !choice.deleteWorktree) return choice;
  if (!worktreePath) return 'cancel';
  return (await confirmArchivingWorktree(worktreePath, workerId)) ? choice : 'cancel';
}

const staged = new Map<string, ArchiveAnswer>();

/** Record the answered choice for the archive aui is about to route to the adapter. */
export function stageArchiveChoice(remoteId: string, choice: ArchiveAnswer): void {
  staged.set(remoteId, choice);
}

/** Consume a staged choice. Undefined when the archive came from a path that never asks. */
export function takeArchiveChoice(remoteId: string): ArchiveAnswer | undefined {
  const choice = staged.get(remoteId);
  staged.delete(remoteId);
  return choice;
}

const discardStaged = new Set<string>();

/** Mark the archive about to run for `remoteId` as a temporary-chat discard, not a worktree archive (todo #346). */
export function stageDiscard(remoteId: string): void {
  discardStaged.add(remoteId);
}

/** Consume the staged discard flag. False for the normal (non-temporary) archive path. */
export function takeDiscard(remoteId: string): boolean {
  return discardStaged.delete(remoteId);
}

const localOnlyRemovalStaged = new Set<string>();

/**
 * Mark the delete about to run for `remoteId` as already handled server-side —
 * the ghost-chat prune (todo #346) reaches this when a discard ran
 * OUTSIDE any row/aui interaction (new-thread-coordinator's abandon cleanup),
 * so the daemon copy is already gone by the time aui's local stale entry is
 * cleaned up. The adapter must skip the network call entirely (a repeat
 * discard/archive of an already-gone chat would 404 and, since aui reverts an
 * optimistic delete on rejection, leave the ghost row in place forever).
 */
export function stageLocalOnlyRemoval(remoteId: string): void {
  localOnlyRemovalStaged.add(remoteId);
}

/** Consume the staged local-only flag. False for every normal archive/delete path. */
export function takeLocalOnlyRemoval(remoteId: string): boolean {
  return localOnlyRemovalStaged.delete(remoteId);
}
