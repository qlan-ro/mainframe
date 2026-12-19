/**
 * Above a draft that arrived through Run on: where it will run, what to
 * confirm before it can, and a way back to where it came from with the
 * prompt intact (J27, J38).
 */
import { useState, type ReactNode } from 'react';
import type { Project } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { useActiveDaemon } from '@/features/daemon/active-daemon-context';
import { DaemonGlyph } from '@/features/daemon/daemon-status';
import type { CheckoutInfo } from './checkout';
import { cancelRunOn, useRunOnHandoff } from './run-on-handoff';
import { useRunOnArrival, type RunOnArrival, type RunOnArrivalView } from './use-run-on-arrival';

const Mono = ({ children }: { children: ReactNode }) => (
  <code className="font-mono text-meta/4.5 text-ink-secondary wrap-anywhere">{children}</code>
);

function Location({ project, checkout }: { project: Project; checkout?: CheckoutInfo }) {
  return (
    <p data-testid="run-on-location" className="text-muted-foreground">
      {project.name} at <Mono>{project.path}</Mono>
      {checkout?.branch && (
        <>
          {' '}
          on <Mono>{checkout.branch}</Mono>
        </>
      )}
    </p>
  );
}

function ChooseProject({ view, state }: { view: RunOnArrivalView; state: Extract<RunOnArrival, { kind: 'choose' }> }) {
  const [picked, setPicked] = useState(state.preselect ?? '');
  const { origin } = view.handoff;
  if (state.projects.length === 0) {
    return <p>{view.workerLabel} has no projects yet. Add one there, or go back.</p>;
  }
  return (
    <>
      <p className="text-muted-foreground">
        {state.missing
          ? `The project chosen before is no longer available on ${view.workerLabel}. `
          : `Nothing is copied from ${origin.worker.label}. `}
        Your prompt stays here until you choose.
      </p>
      <RadioGroup value={picked} onValueChange={setPicked} aria-label={`Projects on ${view.workerLabel}`}>
        {state.projects.map((p) => (
          <label key={p.id} className="flex min-w-0 items-center gap-2" data-testid={`run-on-project-${p.id}`}>
            <RadioGroupItem value={p.id} />
            <span className="min-w-0 truncate">{p.name}</span>
            <Mono>{p.path}</Mono>
          </label>
        ))}
      </RadioGroup>
      <Button
        size="sm"
        data-testid="run-on-confirm"
        disabled={picked === ''}
        onClick={() => view.confirmProject(picked)}
      >
        Use this project
      </Button>
    </>
  );
}

function Body({ view }: { view: RunOnArrivalView }) {
  const { state, workerLabel } = view;
  switch (state.kind) {
    case 'no-project':
      return <p className="text-muted-foreground">Runs without a project. Nothing was copied.</p>;
    case 'loading':
      return <p className="text-muted-foreground">Loading projects on {workerLabel}…</p>;
    case 'choose':
      return <ChooseProject view={view} state={state} />;
    case 'checking':
      return <p className="text-muted-foreground">Checking {state.project.name}…</p>;
    case 'confirm-checkout':
      return (
        <>
          <Location project={state.project} checkout={state.checkout} />
          <ul data-testid="run-on-differences" className="list-disc pl-5 text-warning">
            {state.differences.map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
          <Button size="sm" data-testid="run-on-accept-checkout" onClick={view.acceptCheckout}>
            Use {workerLabel}’s checkout
          </Button>
        </>
      );
    case 'ready':
      return <Location project={state.project} checkout={state.checkout} />;
  }
}

function heading({ state, workerLabel, handoff }: RunOnArrivalView): string {
  const name = handoff.origin.project?.name;
  if (state.kind === 'choose') return `Which project on ${workerLabel} is ${name}?`;
  if (state.kind === 'confirm-checkout') return `${workerLabel} may not have what ${handoff.origin.worker.label} has`;
  return `Runs on ${workerLabel}`;
}

export function RunOnPanel({ threadId }: { threadId: string | null }) {
  return useRunOnHandoff(threadId) ? <ArrivalPanel threadId={threadId} /> : null;
}

function ArrivalPanel({ threadId }: { threadId: string | null }) {
  const view = useRunOnArrival(threadId);
  const { target, switchTo } = useActiveDaemon();
  if (view == null) return null;
  return (
    <section
      data-testid="run-on-panel"
      aria-label="Run on"
      className="flex flex-col items-start gap-2 rounded-lg p-3 text-body ring-1 ring-border ring-inset"
    >
      <h2 className="flex items-center gap-2 font-medium text-foreground">
        <DaemonGlyph kind={target.kind} />
        {heading(view)}
      </h2>
      <Body view={view} />
      <Button variant="ghost" size="sm" data-testid="run-on-back" onClick={() => cancelRunOn(switchTo)}>
        Back to {view.handoff.origin.worker.label}
      </Button>
    </section>
  );
}
