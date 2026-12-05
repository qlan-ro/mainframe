import type { Chat } from '@qlan-ro/mainframe-types';

/**
 * The line shown under the chat title for a session that runs in its own worktree: the
 * worktree's directory name, then its branch. `null` for a session in the project's main
 * checkout (no `worktreePath`), where there is nothing worth saying.
 */
export function worktreeLabel(chat: Pick<Chat, 'worktreePath' | 'branchName'> | undefined): string | null {
  const path = chat?.worktreePath;
  if (!path) return null;
  const directory = path.split(/[\\/]/).filter(Boolean).pop() ?? path;
  return chat.branchName ? `${directory} · ${chat.branchName}` : directory;
}
