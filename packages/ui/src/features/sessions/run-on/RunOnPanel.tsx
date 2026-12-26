/**
 * Above a draft that arrived through Run on: where it will run, what to
 * confirm before it can, and a way back to where it came from with the
 * prompt intact (J27, J38).
 */
import { StateRow } from '@/features/shared/StateRow';
import { workerInSentence } from '@/lib/daemon/local-target';
import type { ReactNode } from 'react';
import type { Project } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { useActiveDaemon } from '@/features/daemon/active-daemon-context';
import { DaemonGlyph } from '@/features/daemon/daemon-status';
import type { CheckoutInfo } from './checkout';
import { ChooseRunOnProject } from './ChooseRunOnProject';
import { Actions, Mono, PathText } from './panel-parts';
import { RevisionSummary } from './RevisionSummary';
import { canReturnFrom, cancelRunOn, useRunOnHandoff } from './run-on-handoff';
import { RunOnInputs } from './RunOnInputs';
import { useRunOnArrival, type RunOnArrivalView } from './use-run-on-arrival';

function Location({ project, path, checkout }: { project: Project; path?: string; checkout?: CheckoutInfo }) {
  return (
    <p data-testid="run-on-location" className="text-muted-foreground">
      {project.name} at <PathText path={path ?? project.path} />
      {checkout?.branch && (
        <>
          {' '}
          on <Mono>{checkout.branch}</Mono>
        </>
      )}
    </p>
  );
}

const Waiting = ({ children, back }: { children: ReactNode; back: ReactNode }) => (
  <>
    <div className="text-muted-foreground">{children}</div>
    {back && <Actions>{back}</Actions>}
  </>
);

interface BodyProps {
  view: RunOnArrivalView;
  threadId: string | null;
  back: ReactNode;
}

function Body({ view, threadId, back }: BodyProps) {
  const { state, workerLabel } = view;
  const again = { onRetry: view.retry, testId: 'run-on-retry' };
  switch (state.kind) {
    case 'no-project':
      return <Waiting back={back}>Runs without a project. Nothing was copied.</Waiting>;
    case 'loading':
      return (
        <Waiting back={back}>
          <StateRow state="loading" message={`Loading projects on ${workerInSentence(workerLabel)}…`} {...again} />
        </Waiting>
      );
    case 'choose':
      return <ChooseRunOnProject view={view} state={state} back={back} />;
    case 'checking':
      return (
        <Waiting back={back}>
          <StateRow state="loading" message={`Checking ${state.project.name}…`} {...again} />
        </Waiting>
      );
    case 'confirm-checkout':
      return (
        <>
          <Location project={state.project} path={state.path} checkout={state.checkout} />
          <RevisionSummary view={view} workerCheckout={state.checkout} comparison={state.comparison} />
          <ul data-testid="run-on-differences" className="list-disc pl-5 text-muted-foreground">
            {state.comparison.differences.map((d) => (
              <li key={d.message} data-diff-kind={d.kind} className={d.staysBehind ? 'text-warning' : undefined}>
                {d.message}
              </li>
            ))}
          </ul>
          <Actions>
            <Button data-testid="run-on-accept-checkout" onClick={view.acceptCheckout}>
              Use {workerInSentence(workerLabel)}’s checkout
            </Button>
            {back}
          </Actions>
        </>
      );
    case 'ready':
      return (
        <>
          <Location project={state.project} path={state.path} checkout={state.checkout} />
          {!view.handoff.origin.project?.folderless && (
            <RevisionSummary view={view} workerCheckout={state.checkout} comparison={state.comparison} />
          )}
          {threadId != null && <RunOnInputs view={view} threadId={threadId} />}
          {back && <Actions>{back}</Actions>}
        </>
      );
  }
}

function heading({ state, workerLabel, handoff }: RunOnArrivalView): string {
  const name = handoff.origin.project?.name;
  if (state.kind === 'choose') {
    if (state.empty) return `${name} has no code on ${workerInSentence(workerLabel)} yet`;
    return state.projects.length === 0
      ? `${name} isn’t on ${workerInSentence(workerLabel)} yet`
      : `Which project on ${workerInSentence(workerLabel)} is ${name}?`;
  }
  if (state.kind === 'confirm-checkout')
    return `${workerLabel} may not have what ${workerInSentence(handoff.origin.worker.label)} has`;
  return `Runs on ${workerInSentence(workerLabel)}`;
}

export function RunOnPanel({ threadId }: { threadId: string | null }) {
  return useRunOnHandoff(threadId) ? <ArrivalPanel threadId={threadId} /> : null;
}

function ArrivalPanel({ threadId }: { threadId: string | null }) {
  const view = useRunOnArrival(threadId);
  const { target, switchTo } = useActiveDaemon();
  if (view == null) return null;
  const origin = view.handoff.origin.worker.label;
  const canReturn = canReturnFrom(view.handoff);
  const back = canReturn && (
    <Button variant="ghost" data-testid="run-on-back" onClick={() => cancelRunOn(switchTo)}>
      Back to {origin}
    </Button>
  );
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
      <Body view={view} threadId={threadId} back={back} />
      {!canReturn && (
        <p data-testid="run-on-no-back" className="text-muted-foreground">
          Your access to {origin} ended when this draft left it. Open {origin} again to check access.
        </p>
      )}
    </section>
  );
}
