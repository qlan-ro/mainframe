import { workerInSentence } from '@/lib/daemon/local-target';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { GitChanges } from './TravelReview';
import type { ChangedCheckout } from './open-continuation';

interface Props {
  change: ChangedCheckout;
  busy: boolean;
  close: () => void;
  confirm: (fingerprint: string) => Promise<void>;
}

export function ReviewCheckout({ change, busy, close, confirm }: Props) {
  const { git, path } = change.review;
  const partial = [git.staged, git.unstaged].some((list) => list.total !== list.items.length);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogContent showCloseButton={false} className="flex max-h-[85vh] flex-col wrap-anywhere">
        <DialogHeader>
          <DialogTitle fade>Files changed on {workerInSentence(change.label)}</DialogTitle>
          <DialogDescription>
            Review the current worktree before opening the continuation. Your edits will stay in place.
          </DialogDescription>
        </DialogHeader>
        <div
          role="region"
          aria-label="Files"
          tabIndex={0}
          className="-mx-2 flex min-h-0 flex-col gap-3 px-2 py-1 overflow-auto focus-visible:focus-line-inset"
        >
          {change.changedAgain && (
            <p role="alert" className="text-sm text-warning">
              The files changed again. Check their contents on {workerInSentence(change.label)} before continuing.
            </p>
          )}
          <p className="font-mono text-xs">
            {path} · {git.manifest.head.slice(0, 8)}
          </p>
          <GitChanges git={git} />
          {!git.staged.total && !git.unstaged.total && <p className="text-sm">The worktree is clean.</p>}
          {partial && (
            <p role="alert" className="text-sm text-fail">
              There are too many changes to review. Check the files on {workerInSentence(change.label)} first.
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={close}>
            Cancel
          </Button>
          <Button busy={busy} disabled={partial} onClick={() => void confirm(git.manifest.fingerprint)}>
            Use these files
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
