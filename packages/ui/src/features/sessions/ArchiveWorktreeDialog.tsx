import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useDialogAnchor } from '@/components/ui/use-dialog-anchor';
import { rowOf } from './sidebar/row-element';
import { Checkbox } from '@/components/ui/checkbox';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { worktreeVerdict, type WorktreeVerdict } from '@qlan-ro/mainframe-client-core/sessions/worktree-removal';
import { workerApi } from '../projects/placement/worker-client';
import { useArchivePrompt, type PendingArchiveRequest } from './runtime/archive-confirm-bridge';
import { worktreeBasename } from './sidebar/worktree-basename';

function useCheck(pending: PendingArchiveRequest) {
  const [result, set] = useState<WorktreeVerdict>();
  useEffect(() => {
    const { worktreePath, workerId, remoteId } = pending;
    if (!worktreePath) return;
    let live = true;
    void workerApi(workerId ?? getActiveDaemon().id)
      .then((api) => api.archiveCheck(remoteId))
      .catch(() => null)
      .then((check) => {
        if (live) set(worktreeVerdict(check, worktreePath));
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
  const cancel = useRef<HTMLButtonElement>(null);
  const [row] = useState(() => rowOf(pending.remoteId));
  return (
    <DialogContent
      {...useDialogAnchor(row, true)}
      role="alertdialog"
      data-testid="sessions-archive-confirm-dialog"
      showCloseButton={false}
      overlayClassName="bg-transparent supports-backdrop-filter:backdrop-blur-none"
      className="w-80 gap-4 p-4"
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        cancel.current?.focus();
      }}
    >
      <DialogHeader>
        <DialogTitle fade>Archive {pending.title || 'this session'}?</DialogTitle>
        <DialogDescription>
          {pending.busy && 'Archiving stops this session and its background tasks. '}
          {pending.worktreePath && (
            <span className="block break-words" role="status">
              {worktreeBasename(pending.worktreePath)} · {result?.message ?? 'Checking worktree…'}
            </span>
          )}
        </DialogDescription>
      </DialogHeader>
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
      <DialogFooter>
        <Button ref={cancel} variant="outline" data-testid="sessions-archive-cancel" onClick={() => resolve('cancel')}>
          Cancel
        </Button>
        <Button
          data-testid={remove ? 'sessions-archive-delete-worktree' : 'sessions-archive-keep-worktree'}
          variant={remove ? 'destructive' : 'default'}
          onClick={() => resolve({ deleteWorktree: remove })}
        >
          {remove ? 'Archive and delete worktree' : 'Archive'}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

export function ArchiveWorktreeDialog() {
  const { pending, resolve } = useArchivePrompt();
  return (
    <Dialog
      open={!!pending}
      onOpenChange={(open) => {
        if (!open) resolve('cancel');
      }}
    >
      {pending && (
        <Question key={JSON.stringify([pending.workerId, pending.remoteId, pending.worktreePath])} pending={pending} />
      )}
    </Dialog>
  );
}
