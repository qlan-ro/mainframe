import { useRef } from 'react';
import type { ConflictFile } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { ConflictFileName } from './ConflictFileName';
import type { BranchPopoverProps } from './BranchPopover';

interface Props {
  branch: string;
  current: string;
  files: ConflictFile[];
  close: () => void;
  resolve: () => void;
  agentComposer: BranchPopoverProps['agentComposer'];
}

export function MergePreview({ branch, current, files, close, resolve, agentComposer }: Props) {
  const asked = useRef(false);
  function ask() {
    agentComposer?.put(
      `Merge ${branch} into ${current}. Resolve the expected conflicts in these files and preserve my uncommitted work:\n\n${files.map((f) => '- ' + f.path).join('\n')}`,
    );
    asked.current = true;
    close();
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent
        data-testid="git-merge-preview"
        showCloseButton={false}
        onCloseAutoFocus={(event) => {
          if (!asked.current) return;
          event.preventDefault();
          agentComposer?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle className="break-words">Merge this branch into {current}?</DialogTitle>
          <FadeLabel className="font-medium">{branch}</FadeLabel>
          <DialogDescription>
            Git can’t merge {files.length} {files.length === 1 ? 'file' : 'files'} by itself. Nothing has changed yet.
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-48 space-y-2.5 overflow-y-auto">
          {files.map((file) => (
            <div key={file.path} className="flex items-center gap-2">
              <ConflictFileName file={file} branches={{ from: branch, into: current }} />
            </div>
          ))}
        </div>
        <DialogFooter>
          <Button data-testid="git-merge-cancel" variant="outline" onClick={close}>
            Cancel
          </Button>
          <Button data-testid="git-merge-resolve" variant="outline" onClick={resolve}>
            Resolve myself
          </Button>
          {agentComposer && (
            <Button data-testid="git-merge-ask" onClick={ask}>
              Ask agent to merge
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
