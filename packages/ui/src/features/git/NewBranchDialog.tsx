/**
 * NewBranchDialog — name input + start-point select for creating a new branch,
 * as a v2 Dialog (opened from the branch menu's "New branch…" item — forms
 * don't live inside Radix menus). BRANCH_NAME_RE ported verbatim from desktop.
 */
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

import { useFieldFeedback } from '@/components/ui/field-feedback';
import { isAboutName, newBranchRefusal } from './new-branch-refusal';
import type { FolderSessions } from './use-branch-sessions';

const BRANCH_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9/_.-]*$/;

export interface NewBranchDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  localBranches: string[];
  remoteBranches: string[];
  currentBranch: string;
  sessionsHere: FolderSessions;
  startFrom?: string;
  initialName?: string;
  onCreate: (name: string, startPoint: string) => Promise<void>;
}

function validate(name: string, localBranches: string[]): string | null {
  if (!name.trim()) return 'Branch name is required';
  if (!/^[a-zA-Z0-9]/.test(name)) return 'A branch name starts with a letter or a number.';
  if (!BRANCH_NAME_RE.test(name)) return 'A branch name can only have letters, numbers and\u00a0-\u00a0_\u00a0.\u00a0/';
  if (localBranches.includes(name)) return 'A branch with this name already exists.';
  return null;
}

function switchNote({ folderName, others }: FolderSessions): string {
  const also =
    others === 1
      ? ', also for the other session that works in that folder'
      : `, also for the ${others} other sessions that work in that folder`;
  return `${folderName ?? 'This folder'} switches to it at once${others ? also : ''}.`;
}

export function NewBranchDialog({
  open,
  onOpenChange,
  localBranches,
  remoteBranches,
  currentBranch,
  sessionsHere,
  startFrom,
  initialName = '',
  onCreate,
}: NewBranchDialogProps) {
  const [name, setName] = useState('');
  const [startPoint, setStartPoint] = useState(startFrom ?? currentBranch);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<string>();
  const [dashed, setDashed] = useState(false);
  const start = useFieldFeedback({ error: refusal });
  const inputRef = useRef<HTMLInputElement>(null);

  // Fresh form every open — the dialog stays mounted across uses.
  useEffect(() => {
    if (!open) return;
    setName(initialName.trim().replace(/\s+/g, '-'));
    setDashed(/\s/.test(initialName.trim()));
    setStartPoint(startFrom ?? currentBranch);
    setCreating(false);
    setError(null);
    setRefusal(undefined);
  }, [open, startFrom, currentBranch, initialName]);

  useEffect(() => {
    if (open) requestAnimationFrame(() => inputRef.current?.focus());
  }, [open]);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    const err = validate(name, localBranches);
    if (err) {
      setError(err);
      return;
    }
    setCreating(true);
    setError(null);
    setRefusal(undefined);
    try {
      await onCreate(name.trim(), startPoint);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      (isAboutName(message) ? setError : setRefusal)(newBranchRefusal(message, startPoint));
    } finally {
      setCreating(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="git-new-branch-dialog" className="sm:max-w-sm" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>New branch</DialogTitle>
          <DialogDescription>{switchNote(sessionsHere)}</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="git-new-branch-name">Branch name</Label>
            <Input
              id="git-new-branch-name"
              data-testid="git-new-branch-name"
              ref={inputRef}
              value={name}
              onChange={(e) => {
                setName(e.target.value.replace(/\s+/g, '-'));
                setDashed(!!e.target.value && (dashed || /\s/.test(e.target.value)));
                setError(null);
              }}
              placeholder="feature/my-branch"
              disabled={creating}
              help={dashed ? 'Spaces became dashes.' : undefined}
              error={error ?? undefined}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label>Start from</Label>
            <Select
              value={startPoint}
              onValueChange={(next) => {
                setStartPoint(next);
                setRefusal(undefined);
              }}
              disabled={creating}
            >
              <SelectTrigger data-testid="git-new-branch-start" className="w-full" {...start.attributes}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper">
                <SelectGroup>
                  <SelectLabel>Local</SelectLabel>
                  {localBranches.map((b) => (
                    <SelectItem key={b} value={b} data-testid={`git-new-branch-start-option-${b}`}>
                      {b}
                    </SelectItem>
                  ))}
                </SelectGroup>
                {remoteBranches.length > 0 && (
                  <SelectGroup>
                    <SelectLabel>Remote</SelectLabel>
                    {remoteBranches.map((b) => (
                      <SelectItem key={b} value={b} data-testid={`git-new-branch-start-option-${b}`}>
                        {b}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                )}
              </SelectContent>
            </Select>
            {start.feedback}
          </div>

          <DialogFooter>
            <Button
              data-testid="git-new-branch-cancel"
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={creating}
            >
              Cancel
            </Button>
            <Button
              data-testid="git-new-branch-create"
              type="submit"
              busy={creating}
              disabledReason={name.trim() ? undefined : 'Name the branch first'}
            >
              Create and switch
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
