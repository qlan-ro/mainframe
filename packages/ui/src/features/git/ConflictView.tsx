/**
 * ConflictView — opens a conflicted file, hands them all to the agent, or aborts,
 * which asks first. Shown for an active merge/rebase operation. No in-app
 * conflict editor.
 */
import type { ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';
import type { BranchListResult, ConflictFile } from '@qlan-ro/mainframe-types';
import { DeletedIn } from './ConflictFileName';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { Button } from '@/components/ui/button';
import { DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { WINDOW_TITLE, WindowScroll } from '@/components/ui/dialog-window';
import { FadeLabel } from '@/components/ui/fade-label';
import { cn } from '@/lib/utils';
import { requestGitConfirm } from './git-confirm';

export interface ConflictViewProps {
  conflictFiles: ConflictFile[];
  /** Absent when git doesn't say which branches are involved. */
  branches?: BranchListResult['operationBranches'];
  onOpenFile?: () => void;
  activeOperation?: 'merge' | 'rebase';
  /** Absent when no open session works in this folder: the dialog then says what to do instead. */
  onAskAgent?: () => void;
  /** Rejects with the reason the question shows. */
  onAbort: () => Promise<void>;
  onAborted: () => void;
}

function conflictTitle(hasConflicts: boolean, activeOperation?: 'merge' | 'rebase'): string {
  if (!activeOperation) return 'Merge / rebase conflicts';
  return `${activeOperation === 'rebase' ? 'Rebase' : 'Merge'} ${hasConflicts ? 'conflicts' : 'in progress'}`;
}

function confirmAbort(label: string, operation: string, action: () => Promise<void>): Promise<boolean> {
  return requestGitConfirm({
    title: `${label}?`,
    body: `The branch goes back to how it was before the ${operation}. Conflicts you have already resolved are lost.`,
    confirmLabel: label,
    cancelLabel: 'Keep going',
    pendingLabel: 'Aborting…',
    destructive: true,
    action,
  });
}

/** What to do about it, for each state the operation can be in. */
function advice(conflicts: boolean, operation: 'merge' | 'rebase' | undefined, agent: boolean): ReactNode {
  const rebasing = operation === 'rebase';
  if (!conflicts && operation)
    return `A ${operation} is in progress. ${rebasing ? 'Continue' : 'Finish'} it in Review, ask an agent to do it, or abort to return to the previous state.`;
  if (agent)
    return 'Press a file to open it. The agent gets a message with these files. You can read and change it before you send it.';
  return (
    <>
      Press a file to open it. No session is open in this folder. Open one and ask its agent to resolve these files, or
      resolve them in your editor, mark them with <code className="font-mono whitespace-nowrap">git add</code> and{' '}
      {rebasing ? 'continue the rebase' : 'commit'}.
    </>
  );
}

function ConflictFiles({ conflictFiles, branches, onOpenFile }: ConflictViewProps) {
  return (
    <WindowScroll className="mt-3 max-h-64">
      {conflictFiles.map((file) => (
        <Button
          key={file.path}
          data-testid={`git-conflict-file-${file.path}`}
          variant="ghost"
          className="flex h-6.5 w-full justify-start gap-3 px-[7px] font-normal focus-visible:focus-line-inset"
          onClick={() => {
            onOpenFile?.();
            emitSurfaceIntent({ type: 'open-file', path: file.path });
          }}
        >
          <FadeLabel fadeStart className="flex-1">
            {file.path}
          </FadeLabel>
          <DeletedIn status={file.status} branches={branches} />
          <span aria-hidden className="font-mono text-meta font-semibold text-fail">
            C
          </span>
        </Button>
      ))}
    </WindowScroll>
  );
}

export function ConflictView(props: ConflictViewProps) {
  const { branches, conflictFiles, activeOperation, onAskAgent, onAbort, onAborted } = props;
  const hasConflicts = conflictFiles.length > 0;
  const abortLabel = activeOperation ? `Abort ${activeOperation}` : 'Abort';
  const joins =
    branches &&
    (activeOperation === 'rebase'
      ? `Rebasing ${branches.from} onto ${branches.into}`
      : `Merging ${branches.from} into ${branches.into}`);
  return (
    <div data-testid="git-conflict-view" className="flex min-w-0 flex-col">
      <DialogTitle className={cn('flex flex-wrap items-center gap-x-2.5', WINDOW_TITLE)}>
        {conflictTitle(hasConflicts, activeOperation)}
        {hasConflicts && (
          <span className="flex items-center gap-1.5 text-body font-semibold text-fail tabular-nums">
            <AlertTriangle aria-hidden className="size-4" />
            {conflictFiles.length}
          </span>
        )}
      </DialogTitle>
      <DialogDescription asChild>
        <div className="mt-1 flex flex-col gap-1 text-body/5">
          {joins && <p className="wrap-anywhere text-foreground">{joins}</p>}
          <p>{advice(hasConflicts, activeOperation, !!onAskAgent)}</p>
        </div>
      </DialogDescription>
      {hasConflicts && <ConflictFiles {...props} />}
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <Button
          data-testid="git-conflict-abort"
          variant="outline"
          onClick={() =>
            void confirmAbort(abortLabel, activeOperation ?? 'operation', onAbort).then((ok) => ok && onAborted())
          }
        >
          {abortLabel}
        </Button>
        {hasConflicts && onAskAgent && (
          <Button data-testid="git-conflict-ask-agent" onClick={onAskAgent}>
            Ask agent to resolve
          </Button>
        )}
      </div>
    </div>
  );
}
