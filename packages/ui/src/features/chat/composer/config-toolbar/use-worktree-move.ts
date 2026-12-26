import { useRef, useState } from 'react';
import type { Chat } from '@qlan-ro/mainframe-types';
import { sessionFolder } from '@/features/sessions/session-folder';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { confirmLeavingFolder } from '@/features/shared/confirm-unsaved-files';
import { attachWorktree, enableWorktree, type WorktreeEntry } from '@/lib/api/git';
import { useProjectsStore } from '@/store/projects';

interface WorktreeMoveOptions {
  chat: Chat;
  setError: (message: string | null) => void;
  onMoved: () => void;
}

/** Moves the session to a new or existing worktree, after asking about unsaved edits it would leave behind. */
export function useWorktreeMove({ chat, setError, onMoved }: WorktreeMoveOptions) {
  const port = useDaemonPort();
  const [submitting, setSubmitting] = useState(false);
  const asking = useRef(false);

  const move = async (request: () => Promise<unknown>, failure: string) => {
    asking.current = true;
    const go = await confirmLeavingFolder(sessionFolder(chat, useProjectsStore.getState().projects));
    asking.current = false;
    if (!go) return;
    setSubmitting(true);
    setError(null);
    try {
      await request();
      onMoved();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : failure);
    } finally {
      setSubmitting(false);
    }
  };

  const enable = (baseBranch: string, branchName: string) =>
    move(() => enableWorktree(port, chat.id, baseBranch, branchName), 'Couldn’t create the worktree');

  const attach = async (wt: WorktreeEntry) => {
    if (!wt.branch) return;
    const branch = wt.branch.replace('refs/heads/', '');
    await move(() => attachWorktree(port, chat.id, wt.path, branch), 'Couldn’t move to the worktree');
  };

  return { submitting, asking, enable, attach };
}
