import { CenteredState } from '@/features/shared/CenteredState';
import { useState, useEffect, useMemo, useRef } from 'react';
import { FadeLabel } from '@/components/ui/fade-label';
import { useProjects } from '@/features/sessions/use-projects';
import { useNow } from '@/lib/use-now';
import { InViewHeader } from '@/lib/view-header';
import { Zap } from 'lucide-react';
import type { AutomationRunSummary } from '../contract';
import { useAutomationNews } from '../data/use-automation-news';
import { useAutomationsNav } from '../data/use-automations-nav';
import { selectAutomationById, selectModalLibrary, useAutomationsStore } from '../data/use-automations-store';
import { runsForAutomation } from '../data/library-cache';
import { useReloadLibrary } from '../data/use-automations-library';
import { LoadState } from '../parts/LoadState';
import { DetailsOverview } from './DetailsOverview';
import { DetailsHeaderActions } from './DetailsHeaderActions';
import { FirstTry } from './FirstTry';
import { RunHistory } from './RunHistory';
import { formatRunMoment } from '../domain/moments';
import { stepKey } from '../editor/issue-focus';
import { RunTrace } from '../run/RunTrace';
import { RUN_STATUS_LABEL } from '../run/status-meta';

/** "failed 2m ago" once a run is over; "running, started 2m ago" until then. */
function runSummary(run: AutomationRunSummary, now: number): string {
  const status = RUN_STATUS_LABEL[run.status].toLowerCase();
  return run.finishedAt == null
    ? `${status}, started ${formatRunMoment(run.startedAt, now)}`
    : `${status} ${formatRunMoment(run.finishedAt, now)}`;
}

function useDetails() {
  const [progress, setProgress] = useState<{ runId: string; label: string }>();
  const openEditor = useAutomationsNav((s) => s.openEditor);
  const automationId = useAutomationsNav((s) => s.detailsAutomationId);
  const selectedRunId = useAutomationsNav((s) => s.selectedRunId);
  const selectRun = useAutomationsNav((s) => s.selectRun);
  const automation = useAutomationsStore(selectAutomationById(automationId));
  const libraries = useAutomationsStore((s) => s.libraries);
  const catalog = useAutomationsStore((s) => s.catalog);
  const library = useAutomationsStore(selectModalLibrary);
  const reload = useReloadLibrary();
  // Read while rendering: the webhook below takes its entry before the effect here runs.
  const connectingWebhook = useAutomationsNav((s) => !!automationId && !!s.webhooksToConnect[automationId]?.length);
  const now = useNow();
  const runs = useMemo(
    () => (automationId == null ? [] : runsForAutomation(libraries, automationId)),
    [libraries, automationId],
  );

  const opened = useRef<string | null>(null);
  useEffect(() => {
    if (opened.current === automationId) return;
    opened.current = automationId;
    if (!connectingWebhook && automationId && !selectedRunId && runs[0]) selectRun(runs[0].id);
  }, [automationId, connectingWebhook, selectedRunId, runs, selectRun]);
  const selectedRun = selectedRunId == null ? undefined : runs.find((r) => r.id === selectedRunId);
  const unseen = useAutomationNews((s) => selectedRunId != null && s.news.some((row) => row.runId === selectedRunId));
  const markSeen = useAutomationNews((s) => s.markSeen);
  useEffect(() => {
    if (unseen && automationId) void markSeen(automationId);
  }, [unseen, automationId, markSeen]);

  return {
    automation,
    automationId,
    selectedRun,
    selectedRunId,
    catalog,
    library,
    reload,
    openEditor,
    selectRun,
    runs,
    untried: runs.length === 0 && !!automation && !library.runsUnknown.includes(automation.id),
    progress,
    setProgress,
    now,
  };
}
type Details = ReturnType<typeof useDetails>;
function Heading({ automation, selectedRun, untried, progress, now }: Details) {
  const { projects } = useProjects();
  if (!automation) return null;
  const { projectId } = automation;
  const project = projectId == null ? 'All projects' : (projects.find((p) => p.id === projectId)?.name ?? projectId);
  const live = selectedRun?.status === 'waiting' || selectedRun?.status === 'running';
  return (
    <InViewHeader>
      <Zap aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      <FadeLabel className="flex-1 text-sm font-semibold">
        {automation.name}
        <span className="ml-1.5 text-body font-normal text-muted-foreground">
          {' '}
          {selectedRun &&
            `${live && progress?.runId === selectedRun.id ? progress.label : runSummary(selectedRun, now)} · `}
          <span data-testid="automations-details-project">{project}</span>
        </span>
      </FadeLabel>
      <DetailsHeaderActions run={selectedRun} automation={automation} untried={untried} />
    </InViewHeader>
  );
}
function Missing({ library, reload }: Details) {
  if (library.error != null || library.loadedAt == null) {
    return (
      <div className="grid h-full place-items-center p-[32px]">
        <LoadState what="this automation" error={library.error} onRetry={reload} testId="automations-details" />
      </div>
    );
  }

  return (
    <div data-testid="automations-details-not-found" className="h-full">
      <CenteredState state="empty" message="This automation no longer exists" />
    </div>
  );
}
export function AutomationDetails() {
  const details = useDetails();
  const { automation, automationId, selectedRun, selectedRunId, openEditor, setProgress } = details;
  if (!automationId) return null;
  if (!automation) return <Missing {...details} />;
  return (
    <div data-testid="automations-details" className="flex h-full min-h-0">
      <Heading {...details} />
      <div className="min-h-0 flex-1 overflow-y-auto">
        {selectedRun ? (
          <RunTrace
            key={selectedRun.id}
            runId={selectedRun.id}
            onProgress={setProgress}
            onEditStep={(id, reason) =>
              openEditor({
                mode: 'edit',
                automationId,
                focus: {
                  key: stepKey(id),
                  failure: reason ? { reason, at: selectedRun.finishedAt ?? selectedRun.startedAt } : undefined,
                },
              })
            }
            isTry={details.runs.every((run) => run.trigger.kind === 'manual')}
          />
        ) : (
          <>
            {details.untried && <FirstTry automation={automation} now={details.now} />}
            <DetailsOverview
              automationId={automation.id}
              description={automation.description}
              definition={automation.definition}
              catalog={details.catalog}
            />
            <RunHistory
              older
              runs={details.runs}
              runsUnknown={details.library.runsUnknown.includes(automation.id)}
              loadError={details.library.error}
              onRetry={details.reload}
              selectedRunId={selectedRunId}
              onSelect={details.selectRun}
            />
          </>
        )}
      </div>
    </div>
  );
}
