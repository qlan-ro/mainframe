import { useEffect } from 'react';
import { FieldMessage } from '@/components/ui/field-feedback';
import { Button } from '@/components/ui/button';
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useWorkerProviders } from '../daemon/use-worker-providers';
import { CheckAgain, WorkerProviderRow } from '../daemon/WorkerProviderRow';
import { WorkerSignInPanel } from '../daemon/WorkerSignInPanel';
import { acceptSignIn, continueWithout, runSetup, type SetupRun } from './run-setup';
import { setupName, type WorkerSetup } from './setups';
import { providerNames, setupSummary } from './step-text';
import { StepList } from './StepList';
import { workerRef } from './steps';

interface Props {
  setup: WorkerSetup;
  run?: SetupRun;
  close: () => void;
  /** Back to the questions, while nothing has been done yet. */
  edit: () => void;
}

/** Mounted only while the setup waits for the person to sign in. */
function SigningIn({ setup, run, close }: Omit<Props, 'edit'>) {
  const state = useWorkerProviders(workerRef(setup));
  const ready = setup.providers.filter(
    (p) => state.statuses[p]?.installed && state.statuses[p].account !== 'signed-out',
  );
  const later = setup.providers.filter((p) => !ready.includes(p));
  const all = setup.providers.every((p) => state.statuses[p]?.account === 'signed-in');
  useEffect(() => {
    if (all) acceptSignIn(setup.id, setup.providers);
  }, [all, setup]);
  const detail = (
    <div className="grid min-w-0 gap-3">
      <div className="flex min-w-0 flex-col divide-y">
        {setup.providers.map((p) => (
          <WorkerProviderRow key={p} provider={p} state={state} />
        ))}
      </div>
      <WorkerSignInPanel state={state} label={setupName(setup)} />
      <FieldMessage error={state.error} />
    </div>
  );
  return (
    <>
      <StepList setup={setup} run={run} detail={detail} />
      <DialogFooter>
        <CheckAgain state={state} providers={setup.providers} />
        <Button type="button" variant="outline" onClick={close}>
          Finish later
        </Button>
        <Button
          type="button"
          disabled={state.checking || state.installing !== null || state.signIn?.exited === false}
          disabledReason={ready.length ? undefined : 'Sign in to a provider first'}
          onClick={() => acceptSignIn(setup.id, ready)}
          data-testid="worker-setup-signed-in"
        >
          {ready.length && later.length ? `Continue without ${providerNames(later)}` : 'Continue'}
        </Button>
      </DialogFooter>
    </>
  );
}

function Failure({ setup, run, close, edit }: Props & { run: Extract<SetupRun, { state: 'failed' }> }) {
  const { message, without, address } = run;
  return (
    <>
      <StepList
        setup={setup}
        run={run}
        detail={
          <div role="alert" className="grid gap-1 text-sm wrap-anywhere">
            <p className="text-fail">{message}</p>
            {address && <p className="font-mono text-xs text-muted-foreground">{address}</p>}
          </div>
        }
      />
      <DialogFooter>
        {without && (
          <Button
            type="button"
            variant="outline"
            className="sm:mr-auto"
            onClick={() => continueWithout(setup.id, without)}
            data-testid="worker-setup-without"
          >
            Continue without {providerNames([without])}
          </Button>
        )}
        <Button
          type="button"
          variant="outline"
          onClick={setup.done.length ? close : edit}
          data-testid={setup.done.length ? 'worker-setup-later' : 'worker-setup-edit'}
        >
          {setup.done.length ? 'Finish later' : 'Back'}
        </Button>
        <Button type="button" autoFocus onClick={() => void runSetup(setup.id)} data-testid="worker-setup-retry">
          Retry
        </Button>
      </DialogFooter>
    </>
  );
}

export function SetupPage(props: Props) {
  const { setup, run, close } = props;
  const name = setupName(setup);
  return (
    <>
      <DialogHeader>
        <DialogTitle>Setting up {name}</DialogTitle>
        <DialogDescription>{setupSummary(setup)}</DialogDescription>
      </DialogHeader>
      {run?.state === 'waiting' ? (
        <SigningIn setup={setup} run={run} close={close} />
      ) : run?.state === 'failed' ? (
        <Failure {...props} run={run} />
      ) : (
        <>
          <StepList setup={setup} run={run} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close} data-testid="worker-setup-close">
              Continue in background
            </Button>
          </DialogFooter>
        </>
      )}
    </>
  );
}
