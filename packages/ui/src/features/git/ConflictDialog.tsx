import { useRef } from 'react';
import type { BranchListResult } from '@qlan-ro/mainframe-types';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { WINDOW_CLOSE } from '@/components/ui/dialog-window';
import type { BranchPopoverProps } from './BranchPopover';
import { conflictMessage } from './conflict-message';
import type { ConflictFile } from '@qlan-ro/mainframe-types';
import { ConflictView } from './ConflictView';

interface ConflictDialogProps {
  open: boolean;
  close: () => void;
  branches: BranchListResult | null;
  conflictFiles: ConflictFile[];
  agentComposer: BranchPopoverProps['agentComposer'];
  onAbort: () => Promise<void>;
}

/** Focuses the dialog itself, so Enter cannot press the abort. */
function focusDialog(event: Event) {
  event.preventDefault();
  (event.currentTarget as HTMLElement).focus();
}

export function ConflictDialog(props: ConflictDialogProps) {
  const { open, close, branches, conflictFiles, agentComposer, onAbort } = props;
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
        className="gap-0"
        closeButtonClassName={WINDOW_CLOSE}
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
        <ConflictView
          branches={branches?.operationBranches}
          onOpenFile={close}
          conflictFiles={conflictFiles}
          activeOperation={operation}
          onAskAgent={agentComposer && askAgent}
          onAbort={onAbort}
          onAborted={close}
        />
      </DialogContent>
    </Dialog>
  );
}
