import { useEffect } from 'react';
import { openSessionById } from '@/lib/session-nav';
import { useThreadItems } from '@/features/sessions/runtime/use-thread-items';
import { threadItemsToSessionItems } from '@/features/sessions/view-model/chat-to-thread-custom';
import type { AutomationTimelineEntry, AutomationRunSummary } from '../contract';
import { selectAutomationById, selectRunById, useAutomationsStore } from '../data/use-automations-store';
import { LoadState } from '../parts/LoadState';
import { RunNodes, stateOf } from './RunNodes';
import { buildRunTree } from './run-timeline';
import { useRunTimeline } from './use-run-timeline';

export interface RunTraceProps {
  runId: string;
  onEditStep?: (id: string, reason: string) => void;
  onProgress?: (p: { runId: string; label: string }) => void;
}

interface BodyProps extends RunTraceProps {
  run: AutomationRunSummary;
  timeline: AutomationTimelineEntry[];
  reload: () => void;
}

function useRunPlan({ run, timeline, onEditStep, onProgress, reload }: BodyProps) {
  const interactions = useAutomationsStore((s) => s.interactions);
  const catalog = useAutomationsStore((s) => s.catalog);
  const automation = useAutomationsStore(selectAutomationById(run.automationId));
  const sessions = threadItemsToSessionItems(useThreadItems());
  const waitingChats = new Set(sessions.filter((s) => s.custom.hasPending).map((s) => s.remoteId ?? s.id));
  const context = {
    catalog,
    interactions,
    onOpenChat: openSessionById,
    onInteractionSubmitted: reload,
    onEditStep,
    waitingChats,
  };
  const steps = automation?.definition.steps ?? [];
  const nodes = buildRunTree(steps, timeline, run.status);
  const live = run.status === 'running' || run.status === 'waiting';
  const current =
    nodes.find((n) => stateOf(n, context) === 'attention') ??
    nodes.find((n) => ['running', 'waiting'].includes(stateOf(n, context)));
  const state = current && stateOf(current, context);
  const status = state === 'attention' ? 'Needs you' : state === 'waiting' ? 'waiting' : 'running';
  const index = steps.findIndex((s) => s.id === current?.ref);
  const label = index < 0 ? status : `${status} · step ${index + 1} of ${steps.length}`;
  useEffect(() => {
    if (live) onProgress?.({ runId: run.id, label });
  }, [onProgress, live, run.id, label]);
  return { nodes, context, live, steps, index };
}
function RunTimelineBody(props: BodyProps) {
  const { run, timeline } = props;
  const { nodes, context, live, steps, index } = useRunPlan(props);
  const error = timeline.some((entry) => entry.error === run.error) ? null : run.error;
  if (!nodes.length && !error && !(live && steps.length))
    return <p className="text-body text-muted-foreground">No steps have run yet.</p>;
  return (
    <>
      <RunNodes nodes={nodes} context={context} plan={live ? steps.slice(index + 1) : undefined} />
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
  return (
    <div data-testid="automations-run-timeline" className="h-full min-h-0 overflow-auto px-4 py-3">
      {(timeline == null || error != null) && (
        <LoadState what="this run" error={error} onRetry={reload} testId="automations-run-load" />
      )}
      {timeline && <RunTimelineBody key={run.id} {...props} run={run} timeline={timeline} reload={reload} />}
    </div>
  );
}
