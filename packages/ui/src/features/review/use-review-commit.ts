/**
 * Commits from Review, and continues a stopped rebase. The result shows in the
 * panel that asked for it, or in a toast once that panel is gone.
 */
import { useEffect, useRef, useState } from 'react';
import { gitCommit, gitContinueRebase } from '@/lib/api/git';
import { mfToast } from '@/lib/toast';
import { announceTreeChange } from './use-tree-signals';

export interface CommittedChanges {
  fileCount: number;
  totalLines: number;
}

/** What was done. The changes themselves are gone from the list by then. */
export type Finished = { kind: 'commit'; changes: CommittedChanges } | { kind: 'merge' } | { kind: 'rebase' };

interface CommitState {
  busy: boolean;
  finished: Finished | null;
  /** The files of the next conflict the rebase stopped at. */
  conflicts: readonly string[] | null;
  error: string | null;
}

interface Outcome {
  state: Partial<CommitState>;
  toast: () => void;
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
  commit: (message: string, treeState: string, changes: CommittedChanges) => void;
  continueRebase: (treeState: string) => void;
}

const IDLE: CommitState = { busy: false, finished: null, conflicts: null, error: null };

/** Runs one request at a time and says how it went where the person is by then. */
function useAttempt(open: boolean, session: string) {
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

  async function attempt(ask: () => Promise<Outcome>, failure: string) {
    const asked = visit.current;
    setState({ ...IDLE, busy: true });
    try {
      const outcome = await ask();
      if (visit.current === asked) setState({ ...IDLE, ...outcome.state });
      else outcome.toast();
    } catch (err: unknown) {
      console.warn('[review]', failure, err);
      const error = err instanceof Error ? err.message : failure;
      if (visit.current === asked) setState({ ...IDLE, error });
      else mfToast.error(failure, { description: error });
    }
    // After a failure too: a failed commit hook leaves the files staged.
    announceTreeChange();
  }

  return { state, attempt };
}

export function useReviewCommit(options: ReviewCommitOptions): ReviewCommit {
  const { session, open, port, projectId, chatId, draftFolder } = options;
  const { state, attempt } = useAttempt(open, session);
  const checkout = draftFolder ? { folder: draftFolder } : chatId;

  function commit(message: string, treeState: string, changes: CommittedChanges) {
    if (!projectId) return;
    const subject = message.split('\n', 1)[0];
    const finished: Finished = changes.fileCount > 0 ? { kind: 'commit', changes } : { kind: 'merge' };
    void attempt(async () => {
      await gitCommit(port, projectId, message, treeState, checkout);
      return { state: { finished }, toast: () => mfToast.success(`Committed “${subject}”`) };
    }, `Could not commit “${subject}”`);
  }

  function continueRebase(treeState: string) {
    if (!projectId) return;
    void attempt(async () => {
      const result = await gitContinueRebase(port, projectId, treeState, checkout);
      if (result.status === 'success') {
        return { state: { finished: { kind: 'rebase' } }, toast: () => mfToast.success('Rebase finished') };
      }
      const { conflicts } = result;
      const description = conflicts.join(', ');
      return {
        state: { conflicts },
        toast: () => mfToast.info('The rebase stopped at another conflict', { description }),
      };
    }, 'Could not continue the rebase');
  }

  return { ...state, commit, continueRebase };
}
