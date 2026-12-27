import type { BranchListResult, ConflictFile } from '@qlan-ro/mainframe-types';
import type { BranchPopoverProps } from './BranchPopover';
import { ConflictDialog } from './ConflictDialog';
import { MergePreview } from './MergePreview';
import { NewBranchDialog } from './NewBranchDialog';
import { RenameBranchDialog } from './RenameBranchDialog';
import type { BranchDialog } from './use-branch-dialog';
import type { FolderSessions } from './use-branch-sessions';

interface Props {
  dialog: BranchDialog;
  setDialog: (dialog: BranchDialog) => void;
  branches: BranchListResult | null;
  sessionsHere: FolderSessions;
  search: string;
  busy: boolean;
  create: (name: string, startPoint: string) => Promise<void>;
  rename: (target: string, next: string) => Promise<void>;
  trial: { branch: string; files: ConflictFile[] } | null;
  closeTrial: () => void;
  resolveTrial: (branch: string) => void;
  conflictOpen: boolean;
  closeConflicts: () => void;
  conflictFiles: ConflictFile[];
  agentComposer: BranchPopoverProps['agentComposer'];
  abort: () => Promise<void>;
}

/** What the branch menu opens in its place. */
export function BranchDialogs(props: Props) {
  const { dialog, setDialog, branches, trial, agentComposer } = props;
  const current = branches?.current ?? '';
  const closed = (open: boolean) => {
    if (!open) setDialog(null);
  };
  return (
    <>
      <NewBranchDialog
        open={dialog?.kind === 'new-branch'}
        onOpenChange={closed}
        localBranches={branches?.local.map((b) => b.name) ?? []}
        remoteBranches={branches?.remote ?? []}
        currentBranch={current}
        sessionsHere={props.sessionsHere}
        startFrom={dialog?.kind === 'new-branch' ? dialog.startFrom : undefined}
        initialName={props.search}
        onCreate={props.create}
      />

      <RenameBranchDialog
        open={dialog?.kind === 'rename'}
        onOpenChange={closed}
        target={dialog?.kind === 'rename' ? dialog.target : ''}
        onSubmit={async (next) => {
          if (dialog?.kind === 'rename') await props.rename(dialog.target, next);
        }}
        busy={props.busy}
      />

      {trial && (
        <MergePreview
          {...trial}
          current={current}
          agentComposer={agentComposer}
          close={props.closeTrial}
          resolve={() => props.resolveTrial(trial.branch)}
        />
      )}
      <ConflictDialog
        open={props.conflictOpen}
        close={props.closeConflicts}
        branches={branches}
        conflictFiles={props.conflictFiles}
        agentComposer={agentComposer}
        onAbort={props.abort}
      />
    </>
  );
}
