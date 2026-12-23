import { Button } from '@/components/ui/button';
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useWorkerProviders } from '../daemon/use-worker-providers';
import { WorkerProviderRow } from '../daemon/WorkerProviderRow';
import { WorkerSignInPanel } from '../daemon/WorkerSignInPanel';
import { acceptSignIn, continueWithout, runSetup, type SetupRun } from './run-setup';
import { setupName, type WorkerSetup } from './setups';
import { providerNames } from './step-text';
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
  const detail = (
    <div className="grid min-w-0 gap-3">
      <div className="flex min-w-0 flex-col divide-y">
        {setup.providers.map((p) => (
          <WorkerProviderRow key={p} provider={p} state={state} fixed />
        ))}
      </div>
      <WorkerSignInPanel state={state} label={setupName(setup)} />
      {state.error && (
        <p role="alert" className="text-sm text-fail">
          {state.error}
        </p>
      )}
    </div>
  );
  return (
    <>
      <StepList setup={setup} run={run} detail={detail} />
      <DialogFooter>
        <Button type="button" variant="outline" onClick={close}>
          Finish later
        </Button>
        <Button
          type="button"
          disabled={!ready.length || state.checking || state.installing !== null || !!state.signIn}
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
  const { message, without } = run;
  return (
    <>
      <StepList
        setup={setup}
        run={run}
        detail={
          <p role="alert" className="text-sm wrap-anywhere text-fail">
            {message}
          </p>
        }
      />
      <DialogFooter>
        {without && (
          <Button
            type="button"
            variant="link"
            className="px-0 sm:mr-auto"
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
        <DialogDescription>
          {setup.target
            ? 'This can take a few minutes. You can close this and finish later.'
            : `Registering it with ${setup.project?.name}.`}
        </DialogDescription>
      </DialogHeader>
      {run?.state === 'waiting' ? (
        <SigningIn setup={setup} run={run} close={close} />
      ) : run?.state === 'failed' ? (
        <Failure {...props} run={run} />
      ) : (
        <>
          <StepList setup={setup} run={run} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close}>
              Finish later
            </Button>
          </DialogFooter>
        </>
      )}
    </>
  );
}
