/** One item of the strip above the composer: its icon, title, action and status, on the list's columns. */
import { FadeLabel } from '@/components/ui/fade-label';
import { useWorkflowRun } from '../../workflow/use-workflow-run';
import { activityStatus } from '@/features/session-panel/activity-status';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { mfToast } from '@/lib/toast';
import { errorMessage } from '@/lib/error-message';
import { ACTIVITY_ICON } from '@/features/session-panel/ActivityRow';
import { cancelActivityJump, jumpToActivitySource } from '@/features/session-panel/activity-source';
import { formatElapsed } from '@/features/session-panel/background-activity-view';
import type { ActivityEntry } from '@/features/session-panel/activity-model';
import { stopKeyOf, stopRequest, useActivateActivity } from '@/features/session-panel/use-activity-actions';
import { useTaskStops } from '@/features/session-panel/task-stop';
import { useStop, type StopRequest } from '@/features/session-panel/use-stop';
import type { StripItem } from './activity-strip-model';
import { STRIP_ACTION, STRIP_ROW } from './strip-chrome';

function jumpToEntry(chatId: string, entry: ActivityEntry) {
  if (!entry.source) return;
  void jumpToActivitySource(chatId, entry.source).then(
    (outcome) => {
      if (outcome === 'missing') mfToast.info(`“${entry.title}” started before the history shown here`);
    },
    (error: unknown) => mfToast.error('Couldn’t load the message', { description: errorMessage(error) }),
  );
}

interface StopActionProps {
  title: string;
  request: StopRequest;
  work: string;
  testId?: string;
}

/** Stop is immediate (K4), as the composer's own is. Absent when this item can't be stopped on its own. */
export function StopAction({ title, request, work, testId = 'composer-activity-stop' }: StopActionProps) {
  const { onStop, stopping } = useStop(title, request, work);
  return (
    <Button
      type="button"
      variant="ghost"
      size="xs"
      data-testid={testId}
      aria-label={stopping ? `Stopping ${title}` : `Stop ${title}`}
      // Not `disabled`, which would drop the focus it has.
      aria-disabled={stopping}
      onClick={onStop}
      className={cn(STRIP_ACTION, 'text-ink-secondary aria-disabled:text-muted-foreground')}
    >
      {stopping ? 'Stopping' : 'Stop'}
    </Button>
  );
}

function OpenAction({ onClick }: { onClick: () => void }) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="xs"
      data-testid="composer-activity-open"
      tabIndex={-1}
      aria-hidden
      onClick={onClick}
      className={cn(STRIP_ACTION, 'text-accent-ink hover:text-foreground')}
    >
      Open
    </Button>
  );
}

export function RowStatus({ needsYou, children }: { needsYou?: boolean; children: string }) {
  return (
    <span
      className={cn(
        'pointer-events-none whitespace-nowrap text-right tabular-nums',
        needsYou ? 'font-medium text-warning' : 'text-muted-foreground',
      )}
    >
      {children}
    </span>
  );
}

interface ItemRowProps {
  item: StripItem;
  chatId: string;
  adapterId?: string;
  now: number;
  /** The first row's trailing slot: the fold control, and how many rows it hides. */
  trailing?: React.ReactNode;
  hidden?: number;
}

export function ItemRow({ item, chatId, adapterId, now, trailing, hidden }: ItemRowProps) {
  const { entry, needsYou, queued } = item;
  const activate = useActivateActivity(chatId);
  const open = activate(entry, {
    cancel: cancelActivityJump,
    jump: entry.source ? () => jumpToEntry(chatId, entry) : undefined,
  });
  useTaskStops(adapterId);
  const stop = stopRequest(entry, chatId, adapterId);
  const run = useWorkflowRun(entry.kind === 'workflow' ? entry.task?.id : undefined);
  const Icon = ACTIVITY_ICON[entry.kind];
  return (
    <div
      role="listitem"
      data-testid={`composer-activity-${entry.id}`}
      data-needs-you={needsYou || undefined}
      className={cn(STRIP_ROW, 'group/activity relative isolate col-span-full grid grid-cols-subgrid')}
    >
      {open && (
        <button
          type="button"
          data-testid="composer-activity-row-open"
          aria-label={`Open ${entry.title}`}
          onClick={open}
          className="absolute inset-0 -z-10 cursor-pointer rounded-md outline-none hover:bg-sidebar-accent focus-visible:focus-line-inset"
        />
      )}
      <Icon aria-hidden className="pointer-events-none size-4 shrink-0 text-muted-foreground" />
      <div className="pointer-events-none flex min-w-0 items-center gap-2">
        {/* Over the row's own button, which has the name and the focus. */}
        <FadeLabel tabIndex={-1} onClick={open} className="pointer-events-auto flex-1 cursor-pointer text-foreground">
          {entry.title}
        </FadeLabel>
        {hidden != null && (
          <span className="shrink-0 text-meta/[1.45] text-muted-foreground tabular-nums">+{hidden}</span>
        )}
      </div>
      <div className="pointer-events-none col-span-2 flex items-center justify-end gap-2 [&_button]:pointer-events-auto">
        {needsYou && open && <OpenAction onClick={open} />}
        <div className="grid items-center justify-items-end">
          {!needsYou && stop && (
            <span className="col-start-1 row-start-1 opacity-0 group-hover/activity:opacity-100 group-focus-within/activity:opacity-100">
              <StopAction title={entry.title} request={stop} work={stopKeyOf(entry, chatId)} />
            </span>
          )}
          <div
            className={cn(
              'col-start-1 row-start-1',
              stop && !needsYou && 'group-hover/activity:invisible group-focus-within/activity:invisible',
            )}
          >
            <RowStatus needsYou={needsYou}>
              {needsYou
                ? 'needs you'
                : queued
                  ? 'queued'
                  : run
                    ? activityStatus(entry, now, run).text
                    : formatElapsed(entry.startedAt, now)}
            </RowStatus>
          </div>
        </div>
      </div>
      {trailing && <span className="pointer-events-none contents [&_button]:pointer-events-auto">{trailing}</span>}
    </div>
  );
}
