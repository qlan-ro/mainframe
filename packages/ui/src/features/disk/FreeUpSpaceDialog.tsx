import { useRef, useState } from 'react';
import type { WorktreeSpace } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { FieldMessage } from '@/components/ui/field-feedback';
import { Separator } from '@/components/ui/separator';
import { StateRow } from '@/features/shared/StateRow';
import { deleteUnusedWorktree } from '@/lib/api/disk';
import { errorMessage } from '@/lib/error-message';
import { mfToast } from '@/lib/toast';
import { canGo, count, roundDiskSize, sizeOf } from './disk-size';
import { useFreeUpSpace } from './free-up-space';
import { useWorktreeSpace } from './use-worktree-space';
import { CanGo, Stay } from './WorktreeGroups';

/** Deletes one worktree after the other, so stopping leaves the rest untouched. */
function useDeletion(port: number, reload: () => void, close: () => void) {
  const [progress, setProgress] = useState<{ done: number; of: number }>();
  const [problem, setProblem] = useState<string>();
  const stopped = useRef(false);

  async function start(worktrees: WorktreeSpace[]) {
    stopped.current = false;
    setProblem(undefined);
    const gone: WorktreeSpace[] = [];
    const kept: string[] = [];
    for (const [done, worktree] of worktrees.entries()) {
      if (stopped.current) break;
      setProgress({ done, of: worktrees.length });
      try {
        await deleteUnusedWorktree(port, worktree.path);
        gone.push(worktree);
      } catch (error) {
        kept.push(`“${worktree.title}”: ${errorMessage(error)}`);
      }
    }
    setProgress(undefined);
    if (gone.length > 0) {
      useFreeUpSpace.setState(({ freed }) => ({ freed: freed + 1 }));
      mfToast.success(`Deleted ${count(gone.length, 'worktree')}`, {
        description: `${roundDiskSize(sizeOf(gone))} is free again.`,
      });
    }
    if (kept.length === 0 && !stopped.current) return close();
    const [first] = kept;
    if (first) setProblem(kept.length === 1 ? `One stayed. ${first}` : `${kept.length} stayed. ${first}`);
    reload();
  }
  return { progress, problem, start, stop: () => (stopped.current = true) };
}

function Content({ port, close }: { port: number; close: () => void }) {
  const { worktrees, failed, reload } = useWorktreeSpace(port, { fresh: true });
  const { progress, problem, start, stop } = useDeletion(port, reload, close);
  const [checked, setChecked] = useState(true);
  const go = canGo(worktrees ?? []);
  const stay = (worktrees ?? []).filter(({ stays }) => stays !== null);
  return (
    <DialogContent
      data-testid="free-space-dialog"
      showCloseButton={false}
      className="max-h-[85vh] grid-rows-[auto_minmax(0,1fr)_auto] gap-5 p-6 sm:max-w-124"
      onInteractOutside={(event) => progress && event.preventDefault()}
      onEscapeKeyDown={(event) => progress && event.preventDefault()}
    >
      <DialogHeader>
        <DialogTitle>Free up space</DialogTitle>
        <DialogDescription>
          This deletes worktree folders. Sessions, branches and commits stay, and an old session can set its worktree up
          again.
        </DialogDescription>
      </DialogHeader>
      <div className="-mx-6 grid min-h-0 gap-4 overflow-auto px-6">
        {failed ? (
          <StateRow
            state="failed"
            message="Couldn’t read the worktrees"
            reason="Mainframe didn’t answer"
            onRetry={reload}
            testId="free-space-retry"
          />
        ) : !worktrees ? (
          <StateRow state="loading" message="Reading the worktrees…" onRetry={null} />
        ) : worktrees.length === 0 ? (
          <StateRow state="empty" message="No worktrees" />
        ) : (
          <>
            <Separator />
            <CanGo worktrees={go} checked={checked} disabled={!!progress} onChange={setChecked} />
            {go.length > 0 && stay.length > 0 && <Separator />}
            <Stay worktrees={stay} />
          </>
        )}
        <FieldMessage error={problem} />
      </div>
      <DialogFooter className="flex-row justify-end">
        <Button variant="outline" data-testid="free-space-cancel" onClick={progress ? stop : close}>
          {progress ? 'Stop' : go.length > 0 ? 'Cancel' : 'Close'}
        </Button>
        {go.length > 0 && (
          <Button
            variant="destructive"
            data-testid="free-space-delete"
            busy={!!progress}
            disabledReason={checked ? undefined : 'Tick what can go first'}
            onClick={() => void start(go)}
          >
            {progress
              ? `Deleting ${progress.done + 1} of ${progress.of}…`
              : `Delete ${go.length}, free ${roundDiskSize(sizeOf(go))}`}
          </Button>
        )}
      </DialogFooter>
    </DialogContent>
  );
}

export function FreeUpSpaceDialog() {
  const port = useFreeUpSpace((s) => s.port);
  const close = () => useFreeUpSpace.setState({ port: null });
  return (
    <Dialog open={port !== null} onOpenChange={(open) => !open && close()}>
      {port !== null && <Content port={port} close={close} />}
    </Dialog>
  );
}
