/**
 * RenameBranchDialog — rename a branch, as a v2 Dialog (opened from the branch
 * menu's Rename… item — forms don't live inside Radix menus).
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
import { FadeLabel } from '@/components/ui/fade-label';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';

export interface RenameBranchDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The branch being renamed; seeds the input on every open. */
  target: string;
  /** Rejects with the reason the field shows. */
  onSubmit: (nextName: string) => Promise<void>;
  busy: boolean;
}

export function RenameBranchDialog({ open, onOpenChange, target, onSubmit, busy }: RenameBranchDialogProps) {
  const [value, setValue] = useState(target);
  const [error, setError] = useState<string>();
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setValue(target);
    setError(undefined);
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [open, target]);

  const next = value.trim();
  const missing = !next ? 'Type a name first' : next === target ? 'The name is still the same' : undefined;

  async function submit() {
    if (busy || missing) return;
    setError(undefined);
    try {
      await onSubmit(next);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="git-rename-view" className="sm:max-w-sm" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>Rename this branch</DialogTitle>
          <DialogDescription asChild>
            <FadeLabel className="font-medium text-foreground">{target}</FadeLabel>
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="git-rename-input">New name</Label>
          <Input
            id="git-rename-input"
            data-testid="git-rename-input"
            ref={inputRef}
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setError(undefined);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void submit();
            }}
            disabled={busy}
            help="Letters, numbers and - _ . / but no spaces."
            error={error}
          />
        </div>

        <DialogFooter>
          <Button data-testid="git-rename-cancel" variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button data-testid="git-rename-submit" onClick={() => void submit()} busy={busy} disabledReason={missing}>
            Rename branch
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
