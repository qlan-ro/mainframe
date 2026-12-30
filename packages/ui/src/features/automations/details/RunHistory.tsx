import { StateRow } from '@/features/shared/StateRow';
import { SectionHeader } from '@/components/ui/section-header';
import { FadeLabel } from '@/components/ui/fade-label';
import { useNow } from '@/lib/use-now';
import { cn } from '@/lib/utils';
import type { AutomationRunSummary } from '../contract';
import { useAutomationsStore } from '../data/use-automations-store';
import { AskState } from '../parts/AskState';
import { LoadState } from '../parts/LoadState';
import { StateWord } from '@/features/shared/StateWord';
import { formatRunMoment } from '../domain/moments';
import { RUN_STATUS_LABEL } from '../run/status-meta';
import { askOf, isLive, pendingRuns } from '../sidebar-list/automation-row-view';

/** The same words as on the automation's own row. */
function RunState({ run }: { run: AutomationRunSummary }) {
  const interactions = useAutomationsStore((s) => s.interactions);
  const agents = useAutomationsStore((s) => s.waitingAgents);
  const ask = askOf(run, { questions: pendingRuns(interactions), agents });
  if (ask) return <AskState chatId={ask.agentId} />;
  if (isLive(run)) return <StateWord state="working" />;
  if (run.status === 'failed') return <StateWord state="failed" />;
  return <span className="text-muted-foreground">{RUN_STATUS_LABEL[run.status]}</span>;
}

function RunRow({
  run,
  now,
  selected,
  onSelect,
}: {
  run: AutomationRunSummary;
  now: number;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      data-testid={`automations-runs-row-${run.id}`}
      aria-pressed={selected}
      onClick={onSelect}
      className={cn(
        'flex items-center gap-[8px] rounded-md px-[10px] py-[7px] text-left text-xs',
        selected ? 'bg-chrome-selected' : 'hover:bg-accent',
      )}
    >
      <FadeLabel className="flex-1">
        {formatRunMoment(run.startedAt, now)}
        {run.late && ' · late'}
      </FadeLabel>
      <RunState run={run} />
    </button>
  );
}

export interface RunHistoryProps {
  older?: boolean;
  runs: AutomationRunSummary[];
  /** The run history failed to load, so an empty list does not mean "never ran". */
  runsUnknown: boolean;
  /** Null while a retry is on its way. */
  loadError: string | null;
  onRetry: () => void | Promise<void>;
  selectedRunId: string | null;
  onSelect: (runId: string | null) => void;
}

export function RunHistory({ older, runs, runsUnknown, loadError, onRetry, selectedRunId, onSelect }: RunHistoryProps) {
  const now = useNow();
  if (older && runs.length <= 5) return null;
  return (
    <div
      data-testid={older ? 'automations-older-runs' : 'automations-recent-runs'}
      className={cn('flex min-w-0 flex-col', older ? 'pl-3' : 'mb-1 ml-3.5 border-l border-border pl-1.5')}
    >
      {older ? (
        <SectionHeader>Older runs</SectionHeader>
      ) : (
        <button
          type="button"
          data-testid="automations-runs-overview"
          aria-pressed={selectedRunId == null}
          onClick={() => onSelect(null)}
          className={cn(
            'rounded-md px-[10px] py-[7px] text-left text-xs font-medium text-foreground',
            selectedRunId == null ? 'bg-chrome-selected' : 'hover:bg-accent',
          )}
        >
          Overview
        </button>
      )}
      {runsUnknown && (
        <div className="px-[10px] py-[7px]">
          <LoadState what="the runs" error={loadError} onRetry={onRetry} testId="automations-runs" />
        </div>
      )}
      {runs.length === 0
        ? !runsUnknown && (
            <div data-testid="automations-runs-empty" className="px-[10px]">
              <StateRow state="empty" message="No runs yet" />
            </div>
          )
        : (older ? runs.slice(5) : runs.slice(0, 5)).map((run) => (
            <RunRow
              key={run.id}
              run={run}
              now={now}
              selected={run.id === selectedRunId}
              onSelect={() => onSelect(run.id)}
            />
          ))}
    </div>
  );
}
