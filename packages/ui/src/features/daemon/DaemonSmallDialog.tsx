import { ASSISTANT, LOCAL_WORKER, preferredWorker, usePlacement } from '@/features/projects/placement/placement-store';
import { WorkerSelect, useWorkerChoices } from '@/features/projects/placement/WorkerSelect';
/**
 * Rename and remove confirmations for a remote daemon. Both are small enough to
 * share one dialog; the kind picks the body.
 */
import { useCallback, useState } from 'react';
import type { KeyboardEvent } from 'react';
import type { DaemonMeta } from '@qlan-ro/mainframe-types';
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
import { Input } from '@/components/ui/input';
import { hasTerminalsOf } from '@/store/worker-terminals';
import { WorkerSessionsWarning } from './WorkerSessionsWarning';

export type SmallDialogKind = 'rename' | 'remove';

interface BodyProps {
  target: DaemonMeta;
  onClose: () => void;
  onConfirm: (label?: string) => void;
}

function WorkerAddress({ host }: { host: string }) {
  return (
    <DialogDescription asChild>
      <FadeLabel className="font-mono">{host}</FadeLabel>
    </DialogDescription>
  );
}

function RenameBody({ target, onClose, onConfirm }: BodyProps) {
  const [label, setLabel] = useState(target.label);
  const trimmed = label.trim();
  const unready = !trimmed ? 'Type a name first' : trimmed === target.label ? 'The name is still the same' : undefined;

  const submit = useCallback(() => {
    if (!unready) onConfirm(trimmed);
  }, [trimmed, unready, onConfirm]);

  const onKeyDown = useCallback(
    (e: KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Enter') submit();
    },
    [submit],
  );

  return (
    <>
      <DialogHeader>
        <DialogTitle>Rename this worker</DialogTitle>
        <WorkerAddress host={target.host} />
      </DialogHeader>
      <Input
        aria-label="Worker name"
        data-testid="daemon-dialog-input"
        value={label}
        onChange={(e) => setLabel(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder="Worker name"
        autoFocus
      />
      <DialogFooter>
        <Button variant="outline" data-testid="daemon-dialog-cancel" onClick={onClose}>
          Cancel
        </Button>
        <Button data-testid="daemon-dialog-confirm" disabledReason={unready} onClick={submit}>
          Rename
        </Button>
      </DialogFooter>
    </>
  );
}

/** Which of this person's bots would have to start somewhere else. */
function useBotsOn({ id, label }: DaemonMeta) {
  const placement = usePlacement();
  const fresh = placement.defaultWorker === id;
  const assistant = preferredWorker(placement) === id && !placement.pins[ASSISTANT];
  const coordinators = Object.values(placement.coordinators).includes(id);
  if (fresh)
    return {
      label: 'New private bots will run on',
      note: `They run on ${label} now${assistant ? ', and so does your assistant' : ''}.`,
    };
  if (coordinators) return { label: 'Bots that start on it will run on', note: `They would start on ${label} now.` };
  if (placement.assistantWorker === id)
    return { label: 'Your assistant will run on', note: `It runs on ${label} now.` };
  return undefined;
}

function RemoveBody({ target, onClose, onConfirm }: BodyProps) {
  const choices = useWorkerChoices().filter((c) => c.id !== target.id);
  const [replacement, setReplacement] = useState(LOCAL_WORKER);
  const bots = useBotsOn(target);
  const closesTerminals = hasTerminalsOf((workerId) => workerId === target.id);
  return (
    <>
      <DialogHeader>
        <DialogTitle className="wrap-anywhere">Remove {target.label}</DialogTitle>
        <DialogDescription>
          {target.label} keeps running. You can pair it again later.
          {closesTerminals && ' Terminals open in its sessions are closed, and what runs in them stops.'}
        </DialogDescription>
      </DialogHeader>
      <WorkerSessionsWarning id={target.id} label={target.label} />
      {bots && (
        <WorkerSelect
          choices={choices}
          stacked
          label={bots.label}
          note={bots.note}
          value={replacement}
          testId="remove-worker-replacement"
          onChange={(id) => id && setReplacement(id)}
        />
      )}
      <DialogFooter>
        <Button variant="outline" data-testid="daemon-dialog-cancel" onClick={onClose}>
          Cancel
        </Button>
        <Button
          variant="destructive"
          data-testid="daemon-dialog-confirm"
          onClick={() => onConfirm(bots ? replacement : undefined)}
        >
          Remove
        </Button>
      </DialogFooter>
    </>
  );
}

/** A cut-off session name would take the focus first. */
function focusDialog(event: Event) {
  event.preventDefault();
  (event.currentTarget as HTMLElement).focus();
}

export function DaemonSmallDialog({
  kind,
  target,
  onClose,
  onConfirm,
}: {
  kind: SmallDialogKind;
  target: DaemonMeta;
  onClose: () => void;
  onConfirm: (label?: string) => void;
}) {
  const Body = kind === 'rename' ? RenameBody : RemoveBody;

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        showCloseButton={false}
        data-testid={`daemon-dialog-${kind}`}
        onOpenAutoFocus={kind === 'remove' ? focusDialog : undefined}
      >
        <Body target={target} onClose={onClose} onConfirm={onConfirm} />
      </DialogContent>
    </Dialog>
  );
}
