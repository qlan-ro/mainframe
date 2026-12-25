import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { FadeLabel } from '@/components/ui/fade-label';
import { Spinner } from '@/components/ui/spinner';
import { useDialogAnchor } from '@/components/ui/use-dialog-anchor';
import type { ConfirmRequest } from '@/lib/confirm-bridge';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { onFirstClick } from '@/lib/first-click';

export interface ConfirmDialogSuppress {
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}

export interface ConfirmDialogProps extends ConfirmRequest {
  open: boolean;
  request?: ConfirmRequest | null;
  onConfirm: () => void;
  onCancel: () => void;
  suppress?: ConfirmDialogSuppress;
}

function SuppressRow({ suppress, testid, busy }: { busy: boolean; suppress: ConfirmDialogSuppress; testid: string }) {
  return (
    <div className="flex items-center gap-2">
      <Checkbox
        id={`${testid}-suppress`}
        data-testid={`${testid}-suppress`}
        disabled={busy}
        checked={suppress.checked}
        onCheckedChange={(value) => suppress.onChange(value === true)}
      />
      <Label htmlFor={`${testid}-suppress`} className="cursor-pointer text-xs text-muted-foreground">
        {suppress.label}
      </Label>
    </div>
  );
}

function useConfirmation({ request, open, onConfirm, action }: ConfirmDialogProps) {
  const identity = open ? (request ?? true) : false;
  const [state, set] = useState({ identity, busy: false, error: '' });
  if (state.identity !== identity) set({ identity, busy: false, error: '' });

  async function run() {
    if (state.busy) return;
    if (action) {
      set({ identity, busy: true, error: '' });
      try {
        await action();
      } catch (reason) {
        const error = reason instanceof Error ? reason.message : String(reason);
        set((current) =>
          current.identity === identity ? { identity, busy: false, error: error || 'Action failed.' } : current,
        );
        return;
      }
      set((current) => (current.identity === identity ? { identity, busy: false, error: '' } : current));
    }
    onConfirm();
  }
  return { ...state, run };
}

function Question({ title, name, body }: ConfirmRequest) {
  return (
    <DialogHeader className="min-w-0">
      <DialogTitle>{title}</DialogTitle>
      <DialogDescription asChild>
        <div className="grid min-w-0 gap-2 text-ink-secondary">
          {name && (
            <FadeLabel className="font-medium text-foreground" tooltipDelay={400}>
              {name}
            </FadeLabel>
          )}
          {body && <p>{body}</p>}
        </div>
      </DialogDescription>
    </DialogHeader>
  );
}

function QuestionActions(
  props: ConfirmDialogProps & Pick<ReturnType<typeof useConfirmation>, 'busy' | 'error' | 'run'>,
) {
  const { busy, error, run, onCancel, destructive, testid = 'confirm-dialog' } = props;
  const { confirmLabel = 'Confirm', cancelLabel = 'Cancel', pendingLabel = 'Working…' } = props;
  return (
    <div className="flex flex-wrap justify-end gap-2">
      <Button
        data-cancel=""
        className="max-w-full h-auto min-h-8 whitespace-normal"
        data-testid={`${testid}-cancel`}
        size="sm"
        variant="outline"
        disabled={busy}
        onClick={onFirstClick(onCancel)}
      >
        {cancelLabel}
      </Button>
      <Button
        className="max-w-full h-auto min-h-8 whitespace-normal"
        data-testid={`${testid}-confirm`}
        size="sm"
        variant={destructive ? 'destructive' : 'default'}
        disabled={busy}
        onClick={onFirstClick(run)}
        aria-live="polite"
      >
        {busy && <Spinner aria-hidden />}
        {busy ? pendingLabel : error ? 'Try again' : confirmLabel}
      </Button>
    </div>
  );
}

export function ConfirmDialog(props: ConfirmDialogProps) {
  const { open, anchor, suppress, onCancel, testid = 'confirm-dialog' } = props;
  const { busy, error, run } = useConfirmation(props);
  const placement = useDialogAnchor(open ? anchor : null);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) onCancel();
      }}
    >
      <DialogContent
        {...placement}
        role="alertdialog"
        data-testid={testid}
        showCloseButton={false}
        overlayClassName="bg-transparent supports-backdrop-filter:backdrop-blur-none"
        className="max-h-[calc(100%-2rem)] w-[300px] grid-cols-1 gap-4 overflow-auto p-4 wrap-anywhere"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.target as HTMLElement).querySelector<HTMLButtonElement>('button[data-cancel]')?.focus();
        }}
      >
        <Question {...props} />
        {suppress && <SuppressRow suppress={suppress} testid={testid} busy={busy} />}
        {error && (
          <p role="alert" className="text-sm text-fail">
            {error}
          </p>
        )}
        <QuestionActions {...props} busy={busy} error={error} run={run} />
      </DialogContent>
    </Dialog>
  );
}
