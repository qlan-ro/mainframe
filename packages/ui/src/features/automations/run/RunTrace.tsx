/**
 * RunTrace — a run's step timeline, fetched on demand and again on every
 * `runRevisions` bump. Resolves everything off `runId` through the store.
 */
import { useState } from 'react';
import { Play, Square, Zap } from 'lucide-react';
import { mfToast } from '@/lib/toast';
import { openSessionById } from '@/lib/session-nav';
import type { AutomationRunSummary, AutomationTimelineEntry } from '../contract';
import { useAutomationsNav } from '../data/use-automations-nav';
import { selectAutomationById, selectRunById, useAutomationsStore } from '../data/use-automations-store';
import { LoadState } from '../parts/LoadState';
import { RunNodes } from './RunNodes';
import { buildRunTree } from './run-timeline';
import { useRunTimeline } from './use-run-timeline';

function errorMessage(err: unknown): string | undefined {
  return err instanceof Error ? err.message : undefined;
}

function RunTimelineBody({
  run,
  timeline,
  defaultOpen,
  onInteractionSubmitted,
}: {
  run: AutomationRunSummary;
  timeline: AutomationTimelineEntry[];
  defaultOpen?: boolean;
  onInteractionSubmitted: () => void;
}) {
  const interactions = useAutomationsStore((s) => s.interactions);
  const catalog = useAutomationsStore((s) => s.catalog);
  const automation = useAutomationsStore(selectAutomationById(run.automationId));
  const nodes = buildRunTree(automation?.definition.steps ?? [], timeline, run.status);
  // Some failures happen between steps (a repeat whose value is not a list, a
  // loop that used up its passes), so no step's record carries the reason.
  const unrecordedError = timeline.some((entry) => entry.error === run.error) ? null : run.error;

  if (nodes.length === 0 && !unrecordedError) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Zap size={14} aria-hidden />
        No steps have run yet.
      </div>
    );
  }
  return (
    <>
      <RunNodes
        nodes={nodes}
        defaultOpen={defaultOpen}
        context={{ catalog, interactions, onOpenChat: openSessionById, onInteractionSubmitted }}
      />
      {unrecordedError && (
        <p data-testid="automations-run-error" className="mt-3 text-xs leading-relaxed wrap-anywhere text-fail">
          {unrecordedError}
        </p>
      )}
    </>
  );
}

export interface RunTraceProps {
  runId: string;
  /** Starts every top-level step expanded — see `RunNodes`'s `defaultOpen`. */
  forceOpenDefault?: boolean;
}

export function RunTrace({ runId, forceOpenDefault = false }: RunTraceProps) {
  const selectRun = useAutomationsNav((s) => s.selectRun);
  const gateway = useAutomationsStore((s) => s.gateway);
  const patchRun = useAutomationsStore((s) => s.patchRun);

  const run = useAutomationsStore(selectRunById(runId));

  const { timeline, error, reload } = useRunTimeline(runId);
  const [cancelling, setCancelling] = useState(false);
  const [starting, setStarting] = useState(false);

  async function handleRunAgain(): Promise<void> {
    if (!run || starting) return;
    setStarting(true);
    try {
      const next: AutomationRunSummary = await gateway.startRun(run.automationId);
      patchRun(next);
      selectRun(next.id);
    } catch (err) {
      mfToast.error('Could not start the run', { description: errorMessage(err) });
    } finally {
      setStarting(false);
    }
  }

  async function handleCancel(): Promise<void> {
    if (!run || cancelling) return;
    setCancelling(true);
    try {
      await gateway.cancelRun(run.id);
      patchRun(await gateway.getRun(run.id));
    } catch (err) {
      mfToast.error('Could not cancel the run', { description: errorMessage(err) });
    } finally {
      setCancelling(false);
    }
  }

  if (!run) {
    return (
      <div
        data-testid="automations-run-not-found"
        className="flex h-full items-center justify-center text-sm text-muted-foreground"
      >
        This run couldn't be found.
      </div>
    );
  }

  const cancellable = run.status === 'running' || run.status === 'waiting';

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center justify-end gap-[8px] border-b border-border px-[16px] py-[10px]">
        {cancellable && (
          <button
            type="button"
            data-testid="automations-run-cancel"
            disabled={cancelling}
            onClick={() => void handleCancel()}
            className="inline-flex h-[26px] items-center gap-[5px] rounded-md border-[0.5px] border-destructive/40 px-[10px] text-xs font-semibold text-destructive hover:bg-destructive/10 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Square size={12} fill="currentColor" aria-hidden />
            Cancel
          </button>
        )}
        <button
          type="button"
          data-testid="automations-run-again"
          disabled={starting}
          onClick={() => void handleRunAgain()}
          className="inline-flex h-[26px] items-center gap-[5px] rounded-md border-[0.5px] border-border px-[10px] text-xs font-semibold text-muted-foreground hover:bg-accent disabled:cursor-not-allowed disabled:opacity-45"
        >
          <Play size={12} className="text-accent-ink" fill="currentColor" aria-hidden />
          Run again
        </button>
      </div>

      <div
        data-testid="automations-run-timeline"
        className="min-h-0 flex-1 overflow-y-auto px-[16px] pt-[14px] pb-[22px]"
      >
        {(timeline == null || error != null) && (
          <LoadState what="this run" error={error} onRetry={reload} testId="automations-run-load" />
        )}
        {timeline && (
          <RunTimelineBody
            // Another run starts with fresh rows, so each row's open state is decided again.
            key={runId}
            run={run}
            timeline={timeline}
            defaultOpen={forceOpenDefault || undefined}
            onInteractionSubmitted={reload}
          />
        )}
      </div>
    </div>
  );
}
