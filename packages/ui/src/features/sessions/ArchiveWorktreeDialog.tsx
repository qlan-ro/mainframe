import { useEffect, useState } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Checkbox } from '@/components/ui/checkbox';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { workerApi } from '../projects/placement/worker-client';
import { useArchivePrompt, type PendingArchiveRequest } from './runtime/archive-confirm-bridge';
import { worktreeBasename } from './sidebar/worktree-basename';

function useCheck(pending: PendingArchiveRequest) {
  const [result, set] = useState<{ safe: boolean; message: string }>();
  useEffect(() => {
    if (!pending.worktreePath) return;
    let live = true;
    void workerApi(pending.workerId ?? getActiveDaemon().id)
      .then((api) => api.archiveCheck(pending.remoteId))
      .then((check) => {
        if (!live) return;
        if (check.path !== pending.worktreePath || (check.reason !== null && !check.reason)) throw new Error();
        set({
          safe: check.reason === null,
          message: check.reason
            ? `Keeping the worktree because ${check.reason}.`
            : check.keepBranch
              ? 'No unsaved work. The branch has unique commits and will stay.'
              : 'No unsaved work.',
        });
      })
      .catch(() => {
        if (live) set({ safe: false, message: 'Couldn’t check the worktree. It will stay.' });
      });
    return () => {
      live = false;
    };
  }, [pending]);
  return result;
}

function Question({ pending }: { pending: PendingArchiveRequest }) {
  const result = useCheck(pending);
  const [checked, set] = useState(false);
  const remove = checked && !!result?.safe;
  const resolve = useArchivePrompt((s) => s.resolve);
  return (
    <AlertDialogContent data-testid="sessions-archive-confirm-dialog">
      <AlertDialogHeader>
        <AlertDialogTitle className="truncate-fade">Archive {pending.title || 'this session'}?</AlertDialogTitle>
        <AlertDialogDescription>
          {pending.busy && 'Archiving stops this session and its background tasks. '}
          {pending.worktreePath && (
            <span className="block break-words" role="status">
              {worktreeBasename(pending.worktreePath)} · {result?.message ?? 'Checking worktree…'}
            </span>
          )}
        </AlertDialogDescription>
      </AlertDialogHeader>
      {result?.safe && (
        <label className="flex items-center gap-2 text-body">
          <Checkbox
            data-testid="sessions-archive-delete-check"
            checked={checked}
            onCheckedChange={(v) => set(v === true)}
          />
          Delete worktree
        </label>
      )}
      <AlertDialogFooter>
        <AlertDialogCancel
          data-testid="sessions-archive-cancel"
          onClick={(e) => {
            e.preventDefault();
            resolve('cancel');
          }}
        >
          Cancel
        </AlertDialogCancel>
        <AlertDialogAction
          data-testid={remove ? 'sessions-archive-delete-worktree' : 'sessions-archive-keep-worktree'}
          variant={remove ? 'destructive' : 'default'}
          onClick={(e) => {
            e.preventDefault();
            resolve({ deleteWorktree: remove });
          }}
        >
          {remove ? 'Archive and delete worktree' : 'Archive'}
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  );
}

export function ArchiveWorktreeDialog() {
  const { pending, resolve } = useArchivePrompt();
  return (
    <AlertDialog
      open={!!pending}
      onOpenChange={(open) => {
        if (!open) resolve('cancel');
      }}
    >
      {pending && (
        <Question key={JSON.stringify([pending.workerId, pending.remoteId, pending.worktreePath])} pending={pending} />
      )}
    </AlertDialog>
  );
}
