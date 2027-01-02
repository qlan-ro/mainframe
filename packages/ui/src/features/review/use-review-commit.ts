/**
 * Commits from Review, and continues a stopped rebase. A finished one closes Review and says so in a notice.
 * After "Commit and push" Review stays, to say where the commit is and offer the pull request.
 */
import { useEffect, useRef, useState } from 'react';
import { gitCommit, gitContinueRebase, gitUndoCommit } from '@/lib/api/git';
import { errorMessage } from '@/lib/error-message';
import { mfToast } from '@/lib/toast';
import { pushCommitted, type CommitEnd } from './review-push';
import { workCommitted } from './review-work';
import { announceTreeChange } from './use-tree-signals';

/** The button whose request is running. */
export type CommitBusy = 'submit' | 'push' | null;

interface CommitState {
  busy: CommitBusy;
  /** The files of the next conflict the rebase stopped at. */
  conflicts: readonly string[] | null;
  error: string | null;
  /** Set once the changes are committed and were to be pushed. */
  end: CommitEnd | null;
}

interface Outcome {
  end?: CommitEnd;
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
  commitAndPush: (message: string, treeState: string, fileCount: number) => void;
  /** Again, after a failed push. */
  push: () => void;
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

const IDLE: CommitState = { busy: null, conflicts: null, error: null, end: null };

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

  async function attempt(busy: CommitBusy, ask: () => Promise<Outcome>, failure: string) {
    const asked = visit.current;
    setState((before) => ({ ...IDLE, busy, end: before.end }));
    try {
      const outcome = await ask();
      const here = visit.current === asked;
      const stays = here && (outcome.conflicts || outcome.end);
      if (here) setState({ ...IDLE, conflicts: outcome.conflicts ?? null, end: outcome.end ?? null });
      if (!stays) outcome.toast();
      if (here && !stays) onFinished();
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

const filesOf = (count: number) => (count ? `${count} ${count === 1 ? 'file' : 'files'}` : null);

function pushToast({ files, place, reason }: CommitEnd) {
  if (place) mfToast.success('Committed and pushed', { description: `${files ?? 'The merge'}, now on ${place}` });
  else mfToast.error('Committed, but couldn’t push', { description: reason });
}

export function useReviewCommit(options: ReviewCommitOptions): ReviewCommit {
  const { session, open, port, projectId, chatId, draftFolder, onFinished } = options;
  const { state, attempt } = useAttempt(open, session, onFinished);
  const checkout = draftFolder ? { folder: draftFolder } : chatId;

  function commit(message: string, treeState: string, fileCount: number) {
    if (!projectId) return;
    const subject = message.split('\n', 1)[0];
    const title = fileCount ? `Committed ${filesOf(fileCount)}` : 'Merge finished';
    void attempt(
      'submit',
      async () => {
        const { commit, canUndo } = await gitCommit(port, projectId, message, treeState, checkout);
        workCommitted(session, message);
        const undo = {
          label: 'Undo',
          onClick: () => void undoCommit(() => gitUndoCommit(port, projectId, commit, checkout)),
        };
        const duration = canUndo ? UNDO_MS : undefined;
        const action = canUndo ? undo : undefined;
        return { toast: () => mfToast.success(title, { description: subject, action, duration }) };
      },
      `Couldn’t commit “${subject}”`,
    );
  }

  function pushed(files: string | null): Promise<Outcome> {
    const push = pushCommitted(port, projectId!, checkout);
    return push.then((result) => {
      const end = { files, ...result };
      return { end, toast: () => pushToast(end) };
    });
  }

  function commitAndPush(message: string, treeState: string, fileCount: number) {
    if (!projectId) return;
    void attempt(
      'push',
      async () => {
        await gitCommit(port, projectId, message, treeState, checkout);
        workCommitted(session, message);
        return pushed(filesOf(fileCount));
      },
      `Couldn’t commit “${message.split('\n', 1)[0]}”`,
    );
  }

  function push() {
    if (projectId && state.end) void attempt('push', () => pushed(state.end!.files), 'Couldn’t push');
  }

  function continueRebase(treeState: string) {
    if (!projectId) return;
    void attempt(
      'submit',
      async () => {
        const result = await gitContinueRebase(port, projectId, treeState, checkout);
        if (result.status === 'success') return { toast: () => mfToast.success('Rebase finished') };
        const { conflicts } = result;
        const description = conflicts.join(', ');
        return { conflicts, toast: () => mfToast.info('The rebase stopped at another conflict', { description }) };
      },
      'Couldn’t continue the rebase',
    );
  }

  return { ...state, commit, commitAndPush, push, continueRebase };
}
