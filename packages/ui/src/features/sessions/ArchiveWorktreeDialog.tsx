import { useEffect, useRef, useState } from 'react';
import { FolderGit2 } from 'lucide-react';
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

interface WorktreeProps {
  path: string;
  result?: WorktreeVerdict;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

function Worktree({ path, result, checked, onChange }: WorktreeProps) {
  return (
    <div className="flex gap-2.5 rounded-lg border border-border px-3 py-2.5">
      <FolderGit2 aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <div className="grid min-w-0 flex-1 gap-0.5">
        <p className="text-body font-medium break-words">
          Worktree “{worktreeBasename(path)}”{result?.safe === false && ' stays'}
        </p>
        <p role="status" className="text-body break-words text-muted-foreground">
          {result?.message ?? 'Checking for unsaved work…'}
        </p>
        {result?.safe && (
          <label className="mt-1.5 flex items-center gap-2 text-body">
            <Checkbox
              data-testid="sessions-archive-delete-check"
              checked={checked}
              onCheckedChange={(v) => onChange(v === true)}
            />
            Also delete the worktree
          </label>
        )}
      </div>
    </div>
  );
}

function Question({ pending }: { pending: PendingArchiveRequest }) {
  const { busy, worktreePath } = pending;
  const result = useCheck(pending);
  const [checked, set] = useState(false);
  const remove = checked && !!result?.safe;
  const resolve = useArchivePrompt((s) => s.resolve);
  const cancel = useRef<HTMLButtonElement>(null);
  const [row] = useState(() => rowOf(pending.remoteId));
  const name = pending.title ? `“${pending.title}”` : 'this session';
  return (
    <DialogContent
      {...useDialogAnchor(row, true)}
      role="alertdialog"
      data-testid="sessions-archive-confirm-dialog"
      showCloseButton={false}
      overlayClassName="bg-transparent supports-backdrop-filter:backdrop-blur-none"
      className="w-96 gap-4 p-5"
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        cancel.current?.focus();
      }}
    >
      <DialogHeader>
        <DialogTitle fade>{`${busy ? 'Stop and archive' : 'Archive'} ${name}?`}</DialogTitle>
        <DialogDescription>
          {busy
            ? 'It hasn’t finished. Archiving stops it, and everything it runs in the background.'
            : 'The conversation stays in Archived sessions.'}
        </DialogDescription>
      </DialogHeader>
      {worktreePath && <Worktree path={worktreePath} result={result} checked={checked} onChange={set} />}
      <DialogFooter>
        <Button ref={cancel} variant="outline" data-testid="sessions-archive-cancel" onClick={() => resolve('cancel')}>
          Cancel
        </Button>
        <Button
          data-testid={remove ? 'sessions-archive-delete-worktree' : 'sessions-archive-keep-worktree'}
          variant={remove || busy ? 'destructive' : 'default'}
          onClick={() => resolve({ deleteWorktree: remove })}
        >
          {remove ? 'Archive and delete worktree' : busy ? 'Stop and archive' : 'Archive'}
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
