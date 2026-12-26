import type { DaemonMeta } from '@qlan-ro/mainframe-types';
import { FieldMessage } from '@/components/ui/field-feedback';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { mfToast } from '@/lib/toast';
import { workerInSentence } from '@/lib/daemon/local-target';
import { useWorkerProviders, type WorkerProvidersState } from './use-worker-providers';
import { PROVIDERS } from './worker-providers';
import { WorkerProviderRow } from './WorkerProviderRow';
import { WorkerSignInPanel } from './WorkerSignInPanel';

interface Props {
  worker: DaemonMeta;
  close: () => void;
}

function Footer({ state, close }: { state: WorkerProvidersState; close: () => void }) {
  const ready = PROVIDERS.some((p) => state.selected[p] && state.statuses[p]?.account === 'signed-in');
  const busy = state.installing !== null;
  function leave() {
    if (!ready) mfToast.info('Finish provider setup later from Account and workers.');
    close();
  }
  return (
    <DialogFooter>
      <Button
        className="mr-auto"
        variant="outline"
        data-testid="worker-providers-refresh"
        disabledReason={busy ? 'Wait for the install to finish' : undefined}
        busy={state.checking}
        onClick={() => void state.refresh()}
      >
        Check again
      </Button>
      <Button
        data-testid="worker-providers-done"
        variant={ready ? 'default' : 'outline'}
        disabledReason={busy ? 'Wait for the install to finish' : undefined}
        onClick={leave}
      >
        {ready ? 'Done' : 'Skip for now'}
      </Button>
    </DialogFooter>
  );
}

export function WorkerProvidersDialog({ worker, close }: Props) {
  const state = useWorkerProviders(worker);
  const busy = state.installing !== null;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogContent showCloseButton={false} data-testid="worker-providers-dialog">
        <DialogHeader>
          <DialogTitle fade>AI providers on {workerInSentence(worker.label)}</DialogTitle>
          <DialogDescription>
            Choose the providers this worker runs. Each one uses its own account, signed in on the worker.
          </DialogDescription>
        </DialogHeader>
        <div className="flex min-w-0 flex-col divide-y">
          {PROVIDERS.map((p) => (
            <WorkerProviderRow key={p} provider={p} state={state} />
          ))}
        </div>
        <WorkerSignInPanel state={state} label={worker.label} />
        <FieldMessage error={state.error ?? undefined} />
        <Footer state={state} close={close} />
      </DialogContent>
    </Dialog>
  );
}
