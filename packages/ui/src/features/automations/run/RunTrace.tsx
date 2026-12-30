import { useEffect } from 'react';
import { STATE_WORDS } from '@/features/shared/StateWord';
import { openSessionById } from '@/lib/session-nav';
import type { AutomationRunSummary, AutomationStep, AutomationTimelineEntry } from '../contract';
import { selectAutomationById, selectRunById, useAutomationsStore } from '../data/use-automations-store';
import { useAskReason } from '../data/use-ask-reason';
import { lateStart } from '../domain/late';
import { LoadState } from '../parts/LoadState';
import { RunReport } from './RunReport';
import { reportOf } from './run-result';
import { askingChat, RunNodes, stateOf } from './RunNodes';
import { planGroup } from './run-plan';
import { buildRunTree } from './run-timeline';
import { useRunTimeline } from './use-run-timeline';
import { useWholeResults } from './use-whole-results';

export interface RunTraceProps {
  runId: string;
  onEditStep?: (id: string, reason?: string) => void;
  /** No trigger started a run yet: the person is still finding out what this automation gives. */
  isTry?: boolean;
  onProgress?: (p: { runId: string; label: string }) => void;
}

interface BodyProps extends RunTraceProps {
  run: AutomationRunSummary;
  timeline: AutomationTimelineEntry[];
  reload: () => void;
}

const NO_STEPS: AutomationStep[] = [];

function useRunPlan({ run, onEditStep, onProgress, reload, ...given }: BodyProps) {
  const interactions = useAutomationsStore((s) => s.interactions);
  const catalog = useAutomationsStore((s) => s.catalog);
  const automation = useAutomationsStore(selectAutomationById(run.automationId));
  const waitingAgents = useAutomationsStore((s) => s.waitingAgents);
  const waitingChats = new Set(Object.keys(waitingAgents).filter((id) => waitingAgents[id] === run.id));
  const steps = automation?.definition.steps ?? NO_STEPS;
  const { whole, timeline } = useWholeResults(run.id, given.timeline, steps);
  const context = {
    catalog,
    interactions,
    onOpenChat: openSessionById,
    onInteractionSubmitted: reload,
    onEditStep,
    waitingChats,
    definition: automation?.definition,
    whole,
  };
  const nodes = buildRunTree(steps, timeline, run.status);
  const live = run.status === 'running' || run.status === 'waiting';
  const current =
    nodes.find((n) => stateOf(n, context) === 'attention') ??
    nodes.find((n) => ['running', 'waiting'].includes(stateOf(n, context)));
  const state = current && stateOf(current, context);
  const reason = useAskReason(current && askingChat(current, context));
  const status = state === 'attention' ? STATE_WORDS[reason] : state === 'waiting' ? 'waiting' : 'running';
  const index = steps.findIndex((s) => s.id === current?.ref);
  // The steps are today's. After an edit they no longer say what this run does next, or left undone.
  const unedited = !!automation && automation.updatedAt <= run.startedAt;
  const label = index < 0 || !unedited ? status : `${status} · step ${index + 1} of ${steps.length}`;
  useEffect(() => {
    if (live) onProgress?.({ runId: run.id, label });
  }, [onProgress, live, run.id, label]);
  if (!unedited || run.status === 'succeeded') return { nodes, context };
  const { plan, nodes: planned } = planGroup({ key: '', label: '', steps, suffix: '', nodes }, live, true);
  return { nodes: planned, context, plan };
}

function RunTimelineBody(props: BodyProps) {
  const { run, timeline } = props;
  const { nodes, context, plan } = useRunPlan(props);
  const error = timeline.some((entry) => entry.error === run.error) ? null : run.error;
  const report = reportOf(run, timeline);
  if (!nodes.length && !error && !plan?.length)
    return <p className="text-body text-muted-foreground">No steps have run yet.</p>;
  return (
    <>
      {report && <RunReport {...report} onChange={props.isTry ? props.onEditStep : undefined} />}
      <RunNodes nodes={nodes} context={context} plan={plan} />
      {error && (
        <p data-testid="automations-run-error" className="mt-3 text-body wrap-anywhere text-fail">
          {error}
        </p>
      )}
    </>
  );
}

export function RunTrace(props: RunTraceProps) {
  const run = useAutomationsStore(selectRunById(props.runId));
  const { timeline, error, reload } = useRunTimeline(props.runId);
  if (!run)
    return (
      <div
        data-testid="automations-run-not-found"
        className="grid h-full place-items-center text-body text-muted-foreground"
      >
        This run couldn't be found.
      </div>
    );
  const late = lateStart(run);
  return (
    <div data-testid="automations-run-timeline" className="h-full min-h-0 overflow-auto px-4 py-3">
      {late && <p className="mb-2 text-body">{late}</p>}
      {(timeline == null || error != null) && (
        <LoadState what="this run" error={error} onRetry={reload} testId="automations-run-load" />
      )}
      {timeline && <RunTimelineBody key={run.id} {...props} run={run} timeline={timeline} reload={reload} />}
    </div>
  );
}
