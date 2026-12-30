import { requestConfirm } from '@/lib/confirm-bridge';
import { unsavedFilesOpenedFrom, unsavedFilesUnder } from '@/store/editor';

const NAMED = 5;

function unsavedEditsIn(files: string[]): string {
  const named = files.length > NAMED ? [...files.slice(0, NAMED), `${files.length - NAMED} more`] : files;
  const last = named[named.length - 1];
  const list = named.length > 1 ? `${named.slice(0, -1).join(', ')} and ${last}` : last;
  return `You have unsaved edits in ${list}.`;
}

/** What deleting `worktreePath` does to the edits in it, or null when there are none. `otherPaths` lead to it too. */
export function unsavedLostWith(
  worktreePath: string,
  workerId?: string,
  otherPaths: readonly string[] = [],
): string | null {
  const paths = [worktreePath, ...otherPaths];
  const files = [...new Set(paths.flatMap((path) => unsavedFilesUnder(path, workerId)))];
  if (files.length === 0) return null;
  return `${unsavedEditsIn(files)} They can’t be saved once the worktree is deleted.`;
}

/** Asks before a session leaves `folder` when that takes unsaved edits out of its sight. Resolves true to go on. */
export async function confirmLeavingFolder(folder: string | undefined): Promise<boolean> {
  const files = folder ? unsavedFilesOpenedFrom(folder) : [];
  if (files.length === 0) return true;
  return requestConfirm({
    title: 'Move without your unsaved edits?',
    body: `${unsavedEditsIn(files)} They stay behind in ${folder} and don’t move with the session.`,
    confirmLabel: 'Move anyway',
    testid: 'unsaved-move-confirm',
  });
}

/** Asks before an archive deletes a worktree that has unsaved edits. Resolves true to go on. */
export async function confirmArchivingWorktree(worktreePath: string, workerId?: string): Promise<boolean> {
  const body = unsavedLostWith(worktreePath, workerId);
  if (body === null) return true;
  return requestConfirm({
    worker: workerId ? null : undefined,
    title: 'Delete the worktree and lose your unsaved edits?',
    body,
    confirmLabel: 'Archive and delete worktree',
    destructive: true,
    testid: 'unsaved-archive-confirm',
  });
}
