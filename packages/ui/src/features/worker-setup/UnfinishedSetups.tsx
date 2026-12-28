import { Button } from '@/components/ui/button';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { Spinner } from '@/components/ui/spinner';
import { DaemonGlyph } from '../daemon/daemon-status';
import { AccountRow, RowMenu } from '../settings/panes/account/AccountRow';
import { runSetup, useSetupRun, type SetupRun } from './run-setup';
import { discardSetup, nextStep, setupName, setupSteps, useUnfinishedSetups, type WorkerSetup } from './setups';
import { stepLabel, providerNames } from './step-text';
import { showSetup } from './view';

function Progress({ setup, run }: { setup: WorkerSetup; run?: SetupRun }) {
  const step = nextStep(setup);
  if (!step) return null;
  const steps = setupSteps(setup);
  const running = run?.state === 'running';
  const waiting = run?.state === 'waiting';
  const label = waiting ? 'Sign in to ' + providerNames(run.waitingFor) : stepLabel(step, setup);
  if (run?.state === 'failed')
    return (
      <span role="alert" className="wrap-anywhere">
        <span className="text-fail">Setup stopped</span> · {run.message}
      </span>
    );
  return (
    <span role="status" className="wrap-anywhere">
      {running && <Spinner aria-hidden className="mr-1 inline size-3" />}
      {waiting && <span className="text-warning">Your turn · </span>}
      {!running && !waiting && 'Next · '}
      {running && step === 'install' ? 'Installing Mainframe on the server' : label} · Step {steps.indexOf(step) + 1} of{' '}
      {steps.length}
    </span>
  );
}

function Row({ setup }: { setup: WorkerSetup }) {
  const { id } = setup;
  const run = useSetupRun(id);
  const running = run?.state === 'running';
  const waiting = run?.state === 'waiting';
  const failed = run?.state === 'failed';
  const name = setupName(setup);
  const view = () => showSetup(id);
  return (
    <AccountRow
      data-testid={`worker-setup-unfinished-${id}`}
      title={name}
      icon={<DaemonGlyph kind="remote" />}
      description={<Progress setup={setup} run={run} />}
    >
      {failed && (
        <Button variant="outline" size="xs" data-testid={`worker-setup-why-${id}`} onClick={view}>
          See why…
        </Button>
      )}
      {!running && (
        <Button
          variant="outline"
          size="xs"
          data-testid={`worker-setup-resume-${id}`}
          onClick={waiting ? view : () => void runSetup(id)}
        >
          {failed ? 'Retry' : waiting ? 'Sign in…' : 'Resume'}
        </Button>
      )}
      <RowMenu testId={`worker-setup-menu-${id}`} about={name}>
        <DropdownMenuItem data-testid={`worker-setup-view-${id}`} onSelect={view}>
          Show all steps…
        </DropdownMenuItem>
        <DropdownMenuItem
          variant="destructive"
          disabledReason={running ? 'Wait for the current step to finish.' : undefined}
          onSelect={() => discardSetup(setup)}
          data-testid={`worker-setup-discard-${id}`}
        >
          Discard setup
        </DropdownMenuItem>
      </RowMenu>
    </AccountRow>
  );
}

/** Those of personal workers. A project lists its own in its Workers tab. */
export function UnfinishedSetups() {
  const setups = useUnfinishedSetups().filter((setup) => !setup.project);
  return setups.map((setup) => <Row key={setup.id} setup={setup} />);
}
