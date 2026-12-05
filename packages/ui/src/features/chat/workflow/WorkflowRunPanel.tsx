/**
 * The workflow run panel: header, phases, agent rows. Opened from the transcript's
 * launcher row (anchored to itself) or from the Activity card's drill-in, which
 * renders its own breadcrumb.
 *
 * Height comes from the column, not a magic max-height: the shell caps and the body
 * scrolls. Every child renders the neutralized run, so a terminal run never shows an
 * agent as live (A9).
 */
import type { ClaudeWorkflowRun } from '@qlan-ro/mainframe-types';
import { useNow } from '@/lib/use-now';
import { neutralizedRun } from './workflow-agent-view';
import { WorkflowAgentOpenerProvider, type OpenWorkflowAgent } from './workflow-agent-opener';
import { runKey } from '@qlan-ro/mainframe-client-core/transcript/workflow/workflow-progress';
import { WorkflowPhaseList } from './WorkflowPhaseList';
import { WorkflowRunPanelHeader } from './WorkflowRunPanelHeader';
import { WorkflowRunUnavailable } from './WorkflowRunUnavailable';
import { WorkflowStaleBanner } from './WorkflowStaleBanner';

export function WorkflowRunPanel({ run, onOpenAgent }: { run: ClaudeWorkflowRun; onOpenAgent?: OpenWorkflowAgent }) {
  const now = useNow();
  const view = neutralizedRun(run, now);
  const key = runKey(view);

  return (
    <WorkflowAgentOpenerProvider value={onOpenAgent ?? null}>
      <div data-testid={`chat-workflow-panel-${key}`} className="flex max-h-[min(440px,56vh)] flex-col">
        <WorkflowRunPanelHeader run={view} now={now} />
        <div className="min-h-0 flex-1 overflow-y-auto px-1 py-1.5">
          {view.status === 'unavailable' ? (
            <WorkflowRunUnavailable />
          ) : (
            <>
              <WorkflowStaleBanner run={view} now={now} />
              <WorkflowPhaseList run={view} />
            </>
          )}
        </div>
      </div>
    </WorkflowAgentOpenerProvider>
  );
}
