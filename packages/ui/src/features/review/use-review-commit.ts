/** Commits from Review. The result shows in the panel that asked for it, or in a toast once that panel is gone. */
import { useEffect, useRef, useState } from 'react';
import { gitCommit } from '@/lib/api/git';
import { mfToast } from '@/lib/toast';
import type { CommittedChanges } from './ReviewCommitRail';
import { announceTreeChange } from './use-tree-signals';

interface CommitState {
  committing: boolean;
  committed: CommittedChanges | null;
  error: string | null;
}

interface ReviewCommitOptions {
  session: string;
  open: boolean;
  port: number;
  projectId: string | undefined;
  chatId: string | undefined;
  /** Where an unsent session will run. */
  draftFolder: string | undefined;
}

export interface ReviewCommit extends CommitState {
  commit: (message: string, changes: CommittedChanges) => Promise<void>;
}

const IDLE: CommitState = { committing: false, committed: null, error: null };

export function useReviewCommit(options: ReviewCommitOptions): ReviewCommit {
  const { session, open, port, projectId, chatId, draftFolder } = options;
  const [state, setState] = useState(IDLE);
  /** One opening of the panel in one session. */
  const visit = useRef<object | null>(null);

  useEffect(() => {
    if (!open) return;
    visit.current = {};
    setState(IDLE);
    return () => {
      visit.current = null;
    };
  }, [open, session]);

  async function commit(message: string, changes: CommittedChanges) {
    if (!projectId) return;
    const asked = visit.current;
    const subject = message.split('\n', 1)[0];
    setState({ ...IDLE, committing: true });
    try {
      await gitCommit(port, projectId, message, draftFolder ? { folder: draftFolder } : chatId);
      if (visit.current === asked) setState({ ...IDLE, committed: changes });
      else mfToast.success(`Committed “${subject}”`);
      announceTreeChange();
    } catch (err: unknown) {
      console.warn('[review] commit failed', err);
      const error = err instanceof Error ? err.message : 'Commit failed';
      if (visit.current === asked) setState({ ...IDLE, error });
      else mfToast.error(`Could not commit “${subject}”`, { description: error });
    }
  }

  return { ...state, commit };
}
