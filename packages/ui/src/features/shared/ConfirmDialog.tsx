import { memo, useLayoutEffect, useRef, useState, type Ref } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { FadeLabel } from '@/components/ui/fade-label';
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
          {name && <FadeLabel className="font-medium text-foreground">{name}</FadeLabel>}
          {body && <p>{body}</p>}
        </div>
      </DialogDescription>
    </DialogHeader>
  );
}

type Progress = Pick<ReturnType<typeof useConfirmation>, 'busy' | 'error' | 'run'>;

function QuestionActions(props: ConfirmDialogProps & Progress & { cancelRef: Ref<HTMLButtonElement> }) {
  const { busy, error, run, onCancel, cancelRef, destructive, testid = 'confirm-dialog' } = props;
  const { confirmLabel = 'Confirm', cancelLabel = 'Cancel', pendingLabel = 'Working…' } = props;
  return (
    <div className="flex flex-wrap justify-end gap-2">
      <Button
        ref={cancelRef}
        className="max-w-full h-auto min-h-8 whitespace-normal"
        data-testid={`${testid}-cancel`}
        variant="outline"
        disabled={busy}
        onClick={onFirstClick(onCancel)}
      >
        {cancelLabel}
      </Button>
      <Button
        className="max-w-full h-auto min-h-8 whitespace-normal"
        data-testid={`${testid}-confirm`}
        variant={destructive ? 'destructive' : 'default'}
        busy={busy}
        onClick={onFirstClick(run)}
        aria-live="polite"
      >
        {busy ? pendingLabel : error ? 'Try again' : confirmLabel}
      </Button>
    </div>
  );
}

type CardProps = ConfirmDialogProps & Progress & { placement: ReturnType<typeof useDialogAnchor> };

function Card({ placement, ...props }: CardProps) {
  const { request, suppress, busy, error, testid = 'confirm-dialog' } = props;
  const cancel = useRef<HTMLButtonElement>(null);
  // The next question can take over an open card, whose focus is still on the last answer.
  useLayoutEffect(() => cancel.current?.focus(), [request]);
  return (
    <DialogContent
      {...placement}
      role="alertdialog"
      data-testid={testid}
      showCloseButton={false}
      overlayClassName="bg-transparent supports-backdrop-filter:backdrop-blur-none"
      className="max-h-[calc(100%-2rem)] w-[300px] grid-cols-1 gap-4 overflow-auto p-4 wrap-anywhere"
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        cancel.current?.focus();
      }}
    >
      <Question {...props} />
      {suppress && <SuppressRow suppress={suppress} testid={testid} busy={busy} />}
      {error && (
        <p role="alert" className="text-sm text-fail">
          {error}
        </p>
      )}
      <QuestionActions {...props} cancelRef={cancel} />
    </DialogContent>
  );
}

/** A closing card keeps the words it had: the question is already gone while it fades out. */
const LastingCard = memo(Card, (_shown, next) => !next.open);

export function ConfirmDialog(props: ConfirmDialogProps) {
  const { open, anchor, onCancel } = props;
  const { busy, error, run } = useConfirmation(props);
  const placement = useDialogAnchor(anchor, open);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) onCancel();
      }}
    >
      <LastingCard {...props} placement={placement} busy={busy} error={error} run={run} />
    </Dialog>
  );
}
