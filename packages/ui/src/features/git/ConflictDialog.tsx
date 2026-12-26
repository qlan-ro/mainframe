import { useRef } from 'react';
import type { BranchListResult } from '@qlan-ro/mainframe-types';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import type { BranchPopoverProps } from './BranchPopover';
import { conflictMessage } from './conflict-message';
import type { ConflictFile } from '@qlan-ro/mainframe-types';
import { ConflictView, conflictTitle } from './ConflictView';

interface ConflictDialogProps {
  open: boolean;
  close: () => void;
  branches: BranchListResult | null;
  conflictFiles: ConflictFile[];
  agentComposer: BranchPopoverProps['agentComposer'];
  onAbort: () => void;
  aborting: boolean;
}

/** Focuses the dialog itself, so Enter cannot press the abort. */
function focusDialog(event: Event) {
  event.preventDefault();
  (event.currentTarget as HTMLElement).focus();
}

export function ConflictDialog(props: ConflictDialogProps) {
  const { open, close, branches, conflictFiles, agentComposer, onAbort, aborting } = props;
  const askedAgent = useRef(false);
  const operation = branches?.activeOperation;
  function askAgent() {
    agentComposer?.put(conflictMessage(conflictFiles, operation));
    askedAgent.current = true;
    close();
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) close();
      }}
    >
      <DialogContent
        className="gap-0 p-0 sm:max-w-sm"
        closeButtonClassName="top-1"
        onOpenAutoFocus={(event) => {
          askedAgent.current = false;
          focusDialog(event);
        }}
        onCloseAutoFocus={(event) => {
          if (!askedAgent.current) return;
          event.preventDefault();
          agentComposer?.focus();
        }}
      >
        <DialogTitle className="sr-only">{conflictTitle(conflictFiles.length > 0, operation)}</DialogTitle>
        <DialogDescription className="sr-only">Resolve or abort the git operation in progress.</DialogDescription>
        <ConflictView
          branches={branches?.operationBranches}
          onOpenFile={close}
          conflictFiles={conflictFiles}
          activeOperation={operation}
          onAskAgent={agentComposer && askAgent}
          onAbort={onAbort}
          aborting={aborting}
        />
      </DialogContent>
    </Dialog>
  );
}
