import type { ReactNode } from 'react';
import { CircleAlert, CircleCheck, CircleDashed, CircleX } from 'lucide-react';
import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';
import type { SetupRun } from './run-setup';
import { setupSteps, type SetupStep, type WorkerSetup } from './setups';
import { stepLabel } from './step-text';

const STATES = {
  done: { text: 'Done', icon: <CircleCheck className="text-success" /> },
  running: { text: 'Working…', icon: <Spinner role="presentation" aria-label={undefined} /> },
  waiting: { text: 'Your turn', icon: <CircleAlert className="text-warning" /> },
  failed: { text: 'Failed', icon: <CircleX className="text-fail" /> },
  todo: { text: '', icon: <CircleDashed className="text-muted-foreground" /> },
};
type StepState = keyof typeof STATES;

function stateOf(step: SetupStep, setup: WorkerSetup, run?: SetupRun): StepState {
  if (setup.done.includes(step)) return 'done';
  if (!run || run.state === 'finished' || run.state === 'paused' || run.step !== step) return 'todo';
  return run.state;
}

interface Props {
  setup: WorkerSetup;
  run?: SetupRun;
  /** What the current step needs from the person, under its row. */
  detail?: ReactNode;
}

export function StepList({ setup, run, detail }: Props) {
  const current = run && run.state !== 'finished' ? run.step : undefined;
  return (
    <>
      <p role="status" className="sr-only">
        {current && `${stepLabel(current, setup)}: ${STATES[stateOf(current, setup, run)].text}`}
      </p>
      <ol aria-label="Setup progress" className="grid min-w-0 gap-3">
        {setupSteps(setup).map((step) => {
          const state = stateOf(step, setup, run);
          const { text, icon } = STATES[state];
          return (
            <li
              key={step}
              data-testid={`worker-setup-step-${step}`}
              data-state={state}
              aria-current={step === current ? 'step' : undefined}
              className="grid min-w-0 gap-2"
            >
              <div className="flex min-w-0 items-start gap-2.5 [&_svg]:mt-0.5 [&_svg]:size-4 [&_svg]:shrink-0">
                {icon}
                <span className={cn('min-w-0 flex-1 wrap-anywhere', state === 'todo' && 'text-muted-foreground')}>
                  {stepLabel(step, setup)}
                </span>
                <span className="shrink-0 text-meta text-muted-foreground">{text}</span>
              </div>
              {step === current && detail && <div className="min-w-0 pl-6.5">{detail}</div>}
            </li>
          );
        })}
      </ol>
    </>
  );
}
