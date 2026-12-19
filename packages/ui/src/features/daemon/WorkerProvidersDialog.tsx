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
import { TerminalInstance } from '@/features/terminal/TerminalInstance';
import { mfToast } from '@/lib/toast';
import { useWorkerProviders, type WorkerProvidersState } from './use-worker-providers';
import { PROVIDER_NAMES, PROVIDERS } from './worker-providers';
import { WorkerProviderRow } from './WorkerProviderRow';

interface Props {
  worker: DaemonMeta;
  close: () => void;
}

function SignInPanel({ state, worker }: { state: WorkerProvidersState; worker: DaemonMeta }) {
  const { signIn } = state;
  if (!signIn) return null;
  return (
    <section data-testid="worker-providers-sign-in" className="flex min-w-0 flex-col gap-2">
      <p className="text-sm">
        Sign in to {PROVIDER_NAMES[signIn.provider]} on {worker.label}. Follow the prompts and finish in your browser.
        The sign-in stays on the worker; Mainframe doesn’t read this terminal.
      </p>
      <div className="h-56 min-h-0 overflow-hidden rounded-md border">
        <TerminalInstance terminalId={signIn.terminalId} visible />
      </div>
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="outline" data-testid="worker-providers-sign-in-cancel" onClick={state.cancel}>
          Close terminal
        </Button>
        <Button size="sm" data-testid="worker-providers-sign-in-check" onClick={state.finish}>
          {signIn.exited ? 'Check sign-in' : 'I’ve signed in'}
        </Button>
      </div>
    </section>
  );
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
        variant="link"
        data-testid="worker-providers-refresh"
        disabled={busy || state.checking}
        onClick={() => void state.refresh()}
      >
        Check again
      </Button>
      <Button
        data-testid="worker-providers-done"
        variant={ready ? 'default' : 'outline'}
        disabled={busy}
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
      <DialogContent showCloseButton={!busy} data-testid="worker-providers-dialog">
        <DialogHeader>
          <DialogTitle>AI providers on {worker.label}</DialogTitle>
          <DialogDescription>
            Choose the providers this worker runs. Each one uses its own account, signed in on the worker.
          </DialogDescription>
        </DialogHeader>
        <div className="flex min-w-0 flex-col divide-y">
          {PROVIDERS.map((p) => (
            <WorkerProviderRow key={p} provider={p} state={state} />
          ))}
        </div>
        <SignInPanel state={state} worker={worker} />
        {state.error && (
          <p role="alert" className="text-sm text-fail">
            {state.error}
          </p>
        )}
        <Footer state={state} close={close} />
      </DialogContent>
    </Dialog>
  );
}
