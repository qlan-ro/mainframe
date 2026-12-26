import { useRef } from 'react';
import { Button } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';
import { Dialog, DialogContent, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import type { BranchPopoverProps } from './BranchPopover';

export function FileName({ path }: { path: string }) {
  const slash = path.lastIndexOf('/');
  return (
    <span className="flex min-w-0 flex-1 items-center gap-2" title={path}>
      <FadeLabel className="max-w-[75%] shrink-0 text-sm">{path.slice(slash + 1)}</FadeLabel>
      {slash > 0 && <FadeLabel className="text-xs text-muted-foreground">{path.slice(0, slash)}</FadeLabel>}
    </span>
  );
}

interface Props {
  branch: string;
  current: string;
  files: string[];
  close: () => void;
  resolve: () => void;
  agentComposer: BranchPopoverProps['agentComposer'];
}

export function MergePreview({ branch, current, files, close, resolve, agentComposer }: Props) {
  const asked = useRef(false);
  function ask() {
    agentComposer?.put(
      `Merge ${branch} into ${current}. Resolve the expected conflicts in these files and preserve my uncommitted work:\n\n${files.map((f) => '- ' + f).join('\n')}`,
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
        <DialogTitle className="break-words">
          Merge {branch} into {current}?
        </DialogTitle>
        <DialogDescription>
          Git can’t merge {files.length} {files.length === 1 ? 'file' : 'files'} by itself. Nothing has changed yet.
        </DialogDescription>
        <div className="max-h-48 space-y-1 overflow-y-auto">
          {files.map((path) => (
            <FileName key={path} path={path} />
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
