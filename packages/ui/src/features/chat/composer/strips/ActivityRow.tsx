/** One item of the strip above the composer: its icon, title, action and status, on the list's columns. */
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
    (error: unknown) => mfToast.error('Could not load the message', { description: errorMessage(error) }),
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
  const Icon = ACTIVITY_ICON[entry.kind];
  return (
    <div
      role="listitem"
      data-testid={`composer-activity-${entry.id}`}
      data-needs-you={needsYou || undefined}
      className={cn(STRIP_ROW, 'relative isolate col-span-full grid grid-cols-subgrid')}
    >
      {open && (
        <button
          type="button"
          data-testid="composer-activity-row-open"
          title={entry.title}
          aria-label={`Open ${entry.title}`}
          onClick={open}
          className="absolute inset-0 -z-10 cursor-pointer rounded-md outline-none hover:bg-sidebar-accent focus-visible:focus-line-inset"
        />
      )}
      <Icon aria-hidden className="pointer-events-none size-4 shrink-0 text-muted-foreground" />
      <div className="pointer-events-none flex min-w-0 items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-foreground">{entry.title}</span>
        {hidden != null && (
          <span className="shrink-0 text-meta/[1.45] text-muted-foreground tabular-nums">+{hidden}</span>
        )}
      </div>
      <span className="pointer-events-none flex justify-end [&_button]:pointer-events-auto">
        {needsYou && open ? (
          <OpenAction onClick={open} />
        ) : (
          stop && <StopAction title={entry.title} request={stop} work={stopKeyOf(entry, chatId)} />
        )}
      </span>
      <RowStatus needsYou={needsYou}>
        {needsYou ? 'needs you' : queued ? 'queued' : formatElapsed(entry.startedAt, now)}
      </RowStatus>
      {trailing && <span className="pointer-events-none contents [&_button]:pointer-events-auto">{trailing}</span>}
    </div>
  );
}
