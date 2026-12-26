import { WorkerSessionsWarning } from './WorkerSessionsWarning';
import { LOCAL_WORKER, usePlacement } from '@/features/projects/placement/placement-store';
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

function RemoveBody({ target, onClose, onConfirm }: BodyProps) {
  const choices = useWorkerChoices().filter((c) => c.id !== target.id);
  const [replacement, setReplacement] = useState(LOCAL_WORKER);
  const affected = usePlacement((s) =>
    [s.defaultWorker, s.assistantWorker, ...Object.values(s.coordinators)].includes(target.id),
  );
  const closesTerminals = hasTerminalsOf((workerId) => workerId === target.id);
  return (
    <>
      <DialogHeader>
        <DialogTitle>Remove this worker?</DialogTitle>
        <FadeLabel className="font-medium">{target.label}</FadeLabel>
        <WorkerAddress host={target.host} />
      </DialogHeader>
      <p className="text-sm text-muted-foreground">
        It leaves this list, and its token is erased from this computer’s keychain. The server keeps running, and you
        can pair it again later.
        {closesTerminals && ' Terminals open in its sessions are closed, and what runs in them stops.'}
      </p>
      <WorkerSessionsWarning id={target.id} />
      {affected && (
        <WorkerSelect
          choices={choices}
          label="New private bots"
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
          onClick={() => onConfirm(affected ? replacement : undefined)}
        >
          Remove worker
        </Button>
      </DialogFooter>
    </>
  );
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
      <DialogContent showCloseButton={false} data-testid={`daemon-dialog-${kind}`}>
        <Body target={target} onClose={onClose} onConfirm={onConfirm} />
      </DialogContent>
    </Dialog>
  );
}
