import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Hint } from '@/components/ui/hint';
import { resumeSetup, useSetupRun } from './run-setup';
import { discardSetup, nextStep, setupName, useUnfinishedSetups, type WorkerSetup } from './setups';
import { stepLabel } from './step-text';

function Row({ setup }: { setup: WorkerSetup }) {
  const running = useSetupRun(setup.id)?.state === 'running';
  const step = nextStep(setup);
  const name = setupName(setup);
  return (
    <li className="flex min-w-0 items-center gap-2 py-2" data-testid={`worker-setup-unfinished-${setup.id}`}>
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span className="truncate font-medium">{name}</span>
        {step && (
          <span className="truncate text-meta text-muted-foreground">
            {running ? 'Working on: ' : 'Next: '}
            {stepLabel(step, setup)}
          </span>
        )}
      </span>
      <Button
        type="button"
        size="sm"
        variant="outline"
        aria-label={`Resume setup of ${name}`}
        onClick={() => resumeSetup(setup.id)}
        data-testid={`worker-setup-resume-${setup.id}`}
      >
        Resume
      </Button>
      <Hint label="Discard setup">
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          disabled={running}
          aria-label={`Discard setup of ${name}`}
          onClick={() => discardSetup(setup)}
          data-testid={`worker-setup-discard-${setup.id}`}
        >
          <X />
        </Button>
      </Hint>
    </li>
  );
}

/** Setups closed before they finished, all of them or those of one Cloud project. */
export function UnfinishedSetups({ projectId }: { projectId?: string }) {
  const all = useUnfinishedSetups();
  const setups = projectId ? all.filter((s) => s.project?.id === projectId) : all;
  if (!setups.length) return null;
  return (
    <section aria-label="Unfinished setups" className="grid min-w-0 gap-1">
      <h3 className="text-meta font-medium text-muted-foreground">Not finished</h3>
      <ul className="divide-y divide-border border-y border-border">
        {setups.map((setup) => (
          <Row key={setup.id} setup={setup} />
        ))}
      </ul>
    </section>
  );
}
