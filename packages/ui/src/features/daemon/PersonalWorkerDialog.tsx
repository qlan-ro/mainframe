import { WorkerSessionsWarning } from './WorkerSessionsWarning';
import { useState } from 'react';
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { mfToast } from '@/lib/toast';
import { nativeMessage, repairWorker } from './personal-worker';
import type { UseDaemonRegistryResult } from './use-daemon-registry';

interface Props {
  registry: UseDaemonRegistryResult;
  repair: DaemonMeta;
  close: () => void;
}

function message(error: unknown) {
  if (error instanceof Error && /^(The worker changed|Couldn’t finish pairing)/.test(error.message))
    return error.message;
  return nativeMessage(error, 'Couldn’t connect. Check your SSH login and try again.');
}

/** Pairs a personal SSH worker again. New ones are added by the wizard in `worker-setup/`. */
export function PersonalWorkerDialog({ registry, repair, close }: Props) {
  const [label, setLabel] = useState(repair.label);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function pairAgain() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const paired = await repairWorker(repair, label.trim());
      await registry.reload();
      mfToast.success(paired.label + ' is paired');
      close();
    } catch (e) {
      setError(message(e));
      setBusy(false);
    }
  }
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && close()}>
      <DialogContent showCloseButton={!busy} data-testid="worker-pair-again-dialog">
        <DialogHeader>
          <DialogTitle>Pair again</DialogTitle>
          <DialogDescription>
            Connects to {repair.host} and pairs it with this Mac. If Mainframe was updated since the last setup, the
            worker restarts and its running work stops.
          </DialogDescription>
        </DialogHeader>
        <WorkerSessionsWarning id={repair.id} repair />
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void pairAgain();
          }}
          className="grid gap-4"
        >
          <div className="grid gap-2">
            <Label htmlFor="ssh-worker-label">Worker name</Label>
            <Input
              id="ssh-worker-label"
              autoFocus
              disabled={busy}
              value={label}
              maxLength={64}
              onChange={(event) => setLabel(event.target.value)}
            />
          </div>
          {error && (
            <p role="alert" className="text-sm text-fail">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={close}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy} data-testid="worker-pair-again-submit">
              {busy ? 'Connecting…' : 'Pair again'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
