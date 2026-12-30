/** Commits from Review, and continues a stopped rebase. A finished one closes Review and says so in a notice. */
import { useEffect, useRef, useState } from 'react';
import { gitCommit, gitContinueRebase, gitUndoCommit } from '@/lib/api/git';
import { errorMessage } from '@/lib/error-message';
import { mfToast } from '@/lib/toast';
import { announceTreeChange } from './use-tree-signals';

interface CommitState {
  busy: boolean;
  /** The files of the next conflict the rebase stopped at. */
  conflicts: readonly string[] | null;
  error: string | null;
}

interface Outcome {
  /** Set when there is more to do. Otherwise the work is finished. */
  conflicts?: readonly string[];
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
  onFinished: () => void;
}

export interface ReviewCommit extends CommitState {
  /** `fileCount` is 0 for a merge that changes nothing. */
  commit: (message: string, treeState: string, fileCount: number) => void;
  continueRebase: (treeState: string) => void;
}

/** Long enough to read the notice and change one's mind. */
const UNDO_MS = 10_000;

async function undoCommit(undo: () => Promise<void>) {
  try {
    await undo();
    mfToast.success('Commit undone', { description: 'Its changes are uncommitted again.' });
  } catch (error) {
    mfToast.error('Couldn’t undo the commit', { description: errorMessage(error) });
  }
  announceTreeChange();
}

const IDLE: CommitState = { busy: false, conflicts: null, error: null };

/** Runs one request at a time and says how it went where the person is by then. */
function useAttempt(open: boolean, session: string, onFinished: () => void) {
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
      const here = visit.current === asked;
      if (here) setState({ ...IDLE, conflicts: outcome.conflicts ?? null });
      if (!here || !outcome.conflicts) outcome.toast();
      if (here && !outcome.conflicts) onFinished();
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
  const { session, open, port, projectId, chatId, draftFolder, onFinished } = options;
  const { state, attempt } = useAttempt(open, session, onFinished);
  const checkout = draftFolder ? { folder: draftFolder } : chatId;

  function commit(message: string, treeState: string, fileCount: number) {
    if (!projectId) return;
    const subject = message.split('\n', 1)[0];
    const title = fileCount ? `Committed ${fileCount} ${fileCount === 1 ? 'file' : 'files'}` : 'Merge finished';
    void attempt(async () => {
      const { commit, canUndo } = await gitCommit(port, projectId, message, treeState, checkout);
      const undo = {
        label: 'Undo',
        onClick: () => void undoCommit(() => gitUndoCommit(port, projectId, commit, checkout)),
      };
      const duration = canUndo ? UNDO_MS : undefined;
      const action = canUndo ? undo : undefined;
      return { toast: () => mfToast.success(title, { description: subject, action, duration }) };
    }, `Couldn’t commit “${subject}”`);
  }

  function continueRebase(treeState: string) {
    if (!projectId) return;
    void attempt(async () => {
      const result = await gitContinueRebase(port, projectId, treeState, checkout);
      if (result.status === 'success') return { toast: () => mfToast.success('Rebase finished') };
      const { conflicts } = result;
      const description = conflicts.join(', ');
      return { conflicts, toast: () => mfToast.info('The rebase stopped at another conflict', { description }) };
    }, 'Couldn’t continue the rebase');
  }

  return { ...state, commit, continueRebase };
}
