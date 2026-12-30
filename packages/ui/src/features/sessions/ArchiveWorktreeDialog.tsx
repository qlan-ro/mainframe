import { useEffect, useId, useRef, useState } from 'react';
import { FileText, TriangleAlert } from 'lucide-react';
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
import { cn } from '@/lib/utils';
import { formatBytes } from '@qlan-ro/mainframe-client-core/format-bytes';
import { FadeLabel } from '@/components/ui/fade-label';
import {
  linkedFilesTitle,
  lostFilesTitle,
  worktreeVerdict,
  type WorktreeVerdict,
} from '@qlan-ro/mainframe-client-core/sessions/worktree-removal';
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

interface FilesProps {
  testId: string;
  title: string;
  files: { path: string; size?: number }[];
  /** They are gone for good. */
  lost?: boolean;
}

function Files({ testId, title, files, lost = false }: FilesProps) {
  const heading = useId();
  if (files.length === 0) return null;
  return (
    <div data-testid={testId} className="mt-2.5 rounded-lg border py-2.5 text-body">
      <p id={heading} className={cn('px-3 pb-1.5 font-medium', lost && 'text-warning')}>
        {lost && <TriangleAlert aria-hidden className="mr-1 inline size-3.5 align-[-2px]" />}
        {title}
      </p>
      <ul
        tabIndex={0}
        aria-labelledby={heading}
        className="grid max-h-34 gap-1.5 overflow-auto px-3 focus-visible:focus-line-inset"
      >
        {files.map(({ path, size }) => (
          <li key={path} className="flex min-w-0 items-center gap-2">
            <FileText aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
            <FadeLabel className="min-w-0 flex-1">{path}</FadeLabel>
            {size !== undefined && <span className="shrink-0 text-muted-foreground">{formatBytes(size)}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Verdict({ result }: Pick<WorktreeProps, 'result'>) {
  return (
    <div role="status" className="text-body break-words text-muted-foreground">
      {result?.warning && (
        <span className="text-warning">
          <TriangleAlert aria-hidden className="mr-1 inline size-3.5 align-[-2px]" />
          {result.warning}{' '}
        </span>
      )}
      {result?.message ?? 'Checking for unsaved work…'}
    </div>
  );
}

function Worktree({ path, result, checked, onChange }: WorktreeProps) {
  const name = `“${worktreeBasename(path)}”`;
  if (!result?.safe)
    return (
      <div className="grid gap-0.5">
        <p className="text-body break-words">{result ? `Its worktree ${name} stays` : `Its worktree ${name}`}</p>
        <Verdict result={result} />
      </div>
    );
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2.5 gap-y-0.5">
      <Checkbox
        id="sessions-archive-delete"
        data-testid="sessions-archive-delete-check"
        className="mt-0.5"
        checked={checked}
        onCheckedChange={(v) => onChange(v === true)}
      />
      <label htmlFor="sessions-archive-delete" className="text-body break-words">
        Also delete its worktree {name}
      </label>
      <div className="col-start-2">
        <Verdict result={result} />
        <Files
          lost
          testId="sessions-archive-lost-files"
          title={lostFilesTitle(result.lost)}
          files={result.lost.map((path) => ({ path }))}
        />
        <Files
          testId="sessions-archive-linked-files"
          title={linkedFilesTitle(result.files.length)}
          files={result.files}
        />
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
      className="w-120 gap-5 p-6"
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
          onClick={() =>
            resolve(remove ? { deleteWorktree: true, changedCopies: result.lost } : { deleteWorktree: false })
          }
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
