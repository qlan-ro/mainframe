import { FadeLabel } from '@/components/ui/fade-label';
import { FieldMessage } from '@/components/ui/field-feedback';
import { useUiPrefs, isSessionPanelSectionOpen } from '@/store/ui-prefs';
import { ActivityBatch, activityGroups, glance } from './ActivityGroups';
/** Everything the session runs or has run: ongoing work first, finished work under Earlier. */
import { useEffect, useRef, useState } from 'react';
import { Check, ChevronRight } from 'lucide-react';
import { useChatExtras } from '@/features/chat/runtime/chat-extras';
import { useWorkflowRun } from '@/features/chat/workflow/use-workflow-run';
import { StateRow } from '@/features/shared/StateRow';
import { cn } from '@/lib/utils';
import type { BackgroundTaskOutput } from '@/lib/api/background-tasks';
import { isOngoing, type ActivityEntry } from './activity-model';
import { groupActivity } from './activity-status';
import { ActivityRow } from './ActivityRow';
import { CommandOutputDialog } from './CommandOutputDialog';
import { PanelEmpty, PanelRow, PanelSection, SECTION_HEADER } from './PanelSection';
import { usePanelControl, type PanelColumnId } from './panel-control-store';
import { useActivityActions, useOpenWorkflowAgent } from './use-activity-actions';
import { useActivityEntries } from './use-activity-entries';
import { useActivityJump, type ActivityJumps } from './use-activity-jump';
import { useFocusLoss, useRowFocus } from './use-row-focus';

interface EntryScope {
  entries: readonly ActivityEntry[];
  chatId: string;
  adapterId?: string;
  columnId: PanelColumnId;
  now: number;
  jumps: ActivityJumps;
  showOutput: (row: ActivityEntry, read: () => Promise<BackgroundTaskOutput>) => void;
  /** A row, or Earlier itself (''), is going away with the focus in it. */
  onFocusLost: (id: string) => void;
}

function Entry({ row, scope }: { row: ActivityEntry; scope: EntryScope }) {
  const run = useWorkflowRun(row.kind === 'workflow' ? row.task?.id : undefined);
  const { readOutput, ...actions } = useActivityActions(row, scope);
  const openAgent = useOpenWorkflowAgent(scope.chatId, scope.columnId);
  return (
    <ActivityRow
      row={row}
      now={scope.now}
      run={run}
      onOpenAgent={run && ((agent) => openAgent(run, agent))}
      onOutput={readOutput && (() => scope.showOutput(row, readOutput))}
      loading={scope.jumps.loadingId === row.id}
      onFocusLost={scope.onFocusLost}
      {...actions}
    />
  );
}

/** The rest of the history isn't loaded, so neither is what it started. */
function LoadEarlierRow() {
  const extras = useChatExtras();
  const history = extras?.state.historyWindow;
  if (!history?.hasMore) return null;
  return (
    <>
      <PanelRow
        data-testid="session-panel-load-earlier"
        disabled={history.loading}
        onClick={() => {
          void extras?.loadEarlier?.().catch(() => undefined /* shown from historyWindow.error */);
        }}
        label="Load earlier messages"
        labelClassName="text-muted-foreground"
      />
      {history.error && (
        <div className="px-4">
          <FieldMessage error={history.error} />
        </div>
      )}
    </>
  );
}

interface EarlierProps {
  earlier: ActivityEntry[];
  failed: number;
  hasMore: boolean;
  /** Whether all tasks were read; until then the row shows no counts. */
  known: boolean;
  scope: EntryScope;
}

function earlierLabel({ earlier, failed, hasMore, known }: EarlierProps): string {
  if (!known) return 'Earlier';
  const count = earlier.length;
  const items = `${count} ${count === 1 ? 'item' : 'items'}`;
  return ['Earlier', hasMore ? `${items} or more` : items, failed > 0 && `${failed} failed`].filter(Boolean).join(', ');
}

function EarlierHeader({ open, onToggle, ...props }: EarlierProps & { open: boolean; onToggle: () => void }) {
  const { earlier, failed, hasMore, known, scope } = props;
  const ref = useRef<HTMLButtonElement>(null);
  useFocusLoss(ref, () => scope.onFocusLost(''));
  return (
    <PanelRow
      ref={ref}
      data-testid="session-panel-activity-earlier"
      data-activity-earlier
      aria-label={earlierLabel(props)}
      aria-expanded={open}
      onClick={onToggle}
      smallIcon
      icon={<ChevronRight className={cn('transition-transform motion-reduce:transition-none', open && 'rotate-90')} />}
      label="Earlier"
      value={
        known && (
          <>
            {failed > 0 && <span className="text-fail">{failed} failed</span>}
            <span className={failed > 0 ? 'ml-1' : undefined}>
              {failed > 0 && '· '}
              {earlier.length}
              {hasMore && '+'}
            </span>
          </>
        )
      }
    />
  );
}

function groupRow(group: ActivityEntry[], scope: EntryScope) {
  const rows = group.map((row) => <Entry key={row.id} row={row} scope={scope} />);
  return group.length === 1 ? (
    rows[0]
  ) : (
    <ActivityBatch key={group[0]!.source!.messageId} rows={group}>
      {rows}
    </ActivityBatch>
  );
}

function Earlier(props: EarlierProps) {
  const { earlier, hasMore, scope } = props;
  const [openIn, setOpenIn] = useState<string>();
  if (earlier.length === 0 && !hasMore) return null;
  const open = openIn === scope.chatId;
  return (
    <>
      <EarlierHeader {...props} open={open} onToggle={() => setOpenIn(open ? undefined : scope.chatId)} />
      {open && (
        <>
          {activityGroups(earlier, scope.entries, false).map((group) => groupRow(group, scope))}
          <LoadEarlierRow />
        </>
      )}
    </>
  );
}

/** Scrolls the section into view each time the column's footer asks to reveal Activity. */
function useActivityReveal(columnId: PanelColumnId) {
  const ref = useRef<HTMLElement>(null);
  const reveals = usePanelControl((s) => s.activityReveals[columnId] ?? 0);
  useEffect(() => {
    if (reveals) ref.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, [reveals]);
  return ref;
}

interface ShownOutput {
  chatId: string;
  row: ActivityEntry;
  read: () => Promise<BackgroundTaskOutput>;
}

/** The section holds the open output, not its row: the row moves to Earlier when its command ends. */
function useShownOutput(chatId: string, entries: readonly ActivityEntry[]) {
  const [shown, setShown] = useState<ShownOutput>();
  const [open, setOpen] = useState(false);
  const row = shown && (entries.find((entry) => entry.id === shown.row.id) ?? shown.row);
  return {
    show: (from: ActivityEntry, read: ShownOutput['read']) => {
      setShown({ chatId, row: from, read });
      setOpen(true);
    },
    output: shown && row && { row, read: shown.read, open: open && shown.chatId === chatId },
    setOpen,
  };
}

interface ShownOutputDialogProps {
  output: Pick<ShownOutput, 'row' | 'read'> & { open: boolean };
  onOpenChange: (open: boolean) => void;
  focusRow: (id: string) => void;
}

function ShownOutputDialog({ output, onOpenChange, focusRow }: ShownOutputDialogProps) {
  const { row, read, open } = output;
  return (
    <CommandOutputDialog
      title={row.title}
      command={row.command}
      read={read}
      running={isOngoing(row.state)}
      open={open}
      onOpenChange={onOpenChange}
      returnFocus={() => focusRow(row.id)}
    />
  );
}

function NoneOngoing({ known, retry }: { known: boolean; retry: () => void }) {
  if (!known) {
    return (
      <PanelEmpty data-testid="session-panel-activity-loading">
        <StateRow state="loading" onRetry={retry} testId="session-panel-activity-retry" message="Loading activity…" />
      </PanelEmpty>
    );
  }
  return (
    <PanelEmpty data-testid="session-panel-activity-empty" icon={<Check />}>
      No background activity
    </PanelEmpty>
  );
}

/** Says what a folded section leaves out: work that waits has no row there. */
function activityCounts(ongoing: readonly ActivityEntry[], failed: number): string {
  const count = (state: ActivityEntry['state']) => ongoing.filter((row) => row.state === state).length;
  const [queued, scheduled] = [count('queued'), count('scheduled')];
  return [
    [count('running'), 'running'],
    [queued + scheduled, queued && scheduled ? 'waiting' : queued ? 'queued' : 'scheduled'],
    [failed, 'failed'],
  ]
    .filter(([total]) => total)
    .map((part) => part.join(' '))
    .join(' · ');
}

export function ActivitySection({ columnId }: { columnId: PanelColumnId }) {
  const sectionRef = useActivityReveal(columnId);
  const hasMore = useChatExtras()?.state.historyWindow?.hasMore ?? false;
  const { entries, chatId = '', adapterId, known, loadError, retry, now } = useActivityEntries();
  const { ongoing, earlier, failed } = groupActivity(entries);
  const jumps = useActivityJump(chatId, columnId);
  const { show, output, setOpen } = useShownOutput(chatId, entries);
  const { focusRow, onFocusLost } = useRowFocus(sectionRef, chatId, earlier);
  const open = useUiPrefs((s) => isSessionPanelSectionOpen(s.sessionPanelSections, 'activity'));
  const toggle = useUiPrefs((s) => s.toggleSessionPanelSection);
  const groups = activityGroups(ongoing, entries, true);
  const counts = activityCounts(ongoing, failed);
  const prior = activityGroups(earlier, entries, false).flat();
  const scope: EntryScope = { entries, chatId, adapterId, columnId, now, jumps, showOutput: show, onFocusLost };
  return (
    <PanelSection
      ref={sectionRef}
      section="activity"
      header={
        <h3>
          <button
            data-testid="session-panel-activity-toggle"
            type="button"
            aria-expanded={open}
            onClick={() => toggle('activity')}
            className={cn(SECTION_HEADER, 'focus-visible:focus-line-inset')}
          >
            <ChevronRight className={cn('size-3', open && 'rotate-90')} />
            Activity
            {known && <FadeLabel className="ml-auto">{counts}</FadeLabel>}
          </button>
        </h3>
      }
      data-testid="session-panel-card-activity"
      // Clears the panel's sticky title.
      className="scroll-mt-11"
    >
      {ongoing.length === 0 && !loadError && <NoneOngoing retry={retry} known={known} />}
      {(open ? groups : glance(groups)).map((group) => groupRow(group, scope))}
      {open && (
        <Earlier
          earlier={prior}
          failed={prior.filter((row) => row.state === 'failed').length}
          hasMore={hasMore}
          known={known}
          scope={scope}
        />
      )}
      {loadError && (
        <div className="px-4 py-1">
          <StateRow
            state="failed"
            message="Couldn’t load all activity"
            reason={loadError}
            onRetry={retry}
            testId="session-panel-activity-retry"
          />
        </div>
      )}
      {output && <ShownOutputDialog output={output} onOpenChange={setOpen} focusRow={focusRow} />}
    </PanelSection>
  );
}
