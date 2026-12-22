'use client';

/**
 * The session's ongoing work, above the card (K4, K5). Every item is a row;
 * a chevron folds them to one, and the choice is remembered. While a request
 * shows above the composer the strip steps back to one line and leaves out
 * the item being answered (K10).
 */
import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { mfToast } from '@/lib/toast';
import { errorMessage } from '@/lib/error-message';
import { ACTIVITY_ICON } from '@/features/session-panel/ActivityRow';
import { cancelActivityJump, jumpToActivitySource } from '@/features/session-panel/activity-source';
import { formatElapsed } from '@/features/session-panel/background-activity-view';
import type { ActivityEntry } from '@/features/session-panel/activity-model';
import { stopKeyOf, stopRequest, useActivateActivity } from '@/features/session-panel/use-activity-actions';
import { useTurnStalled } from '../../runtime/use-turn-stalled';
import { useActivityEntries } from '@/features/session-panel/use-activity-entries';
import { useTaskStops } from '@/features/session-panel/task-stop';
import { useStop, type StopRequest } from '@/features/session-panel/use-stop';
import { useUiPrefs } from '@/store/ui-prefs';
import { useGateQueue } from '../../gates/use-gate-queue';
import { ComposerHint } from '../composer-card-context';
import { stripItems, stripSummary, type StripItem } from './activity-strip-model';
import { TOP_STRIP } from './strip-chrome';

const ROW = 'min-h-7 min-w-0 items-center rounded-md pr-0.5 pl-2 text-small text-ink-secondary';
const TOGGLE =
  'size-6 shrink-0 rounded-sm text-muted-foreground hover:bg-sidebar-accent aria-expanded:bg-transparent aria-expanded:text-muted-foreground dark:hover:bg-sidebar-accent';
const ACTION = 'h-6 shrink-0 rounded-sm px-[7px] text-meta/[1.45] hover:bg-sidebar-accent';

function jumpToEntry(chatId: string, entry: ActivityEntry) {
  if (!entry.source) return;
  void jumpToActivitySource(chatId, entry.source).then(
    (outcome) => {
      if (outcome === 'missing') mfToast.info(`“${entry.title}” started before the history shown here`);
    },
    (error: unknown) => mfToast.error('Could not load the message', { description: errorMessage(error) }),
  );
}

/** Stop is immediate (K4), as the composer's own is. Absent when this item can't be stopped on its own. */
function StopAction({ title, request, work }: { title: string; request: StopRequest; work: string }) {
  const { onStop, stopping } = useStop(title, request, work);
  return (
    <Button
      type="button"
      variant="ghost"
      size="xs"
      data-testid="composer-activity-stop"
      aria-label={stopping ? `Stopping ${title}` : `Stop ${title}`}
      // Not `disabled`, which would drop the focus it has.
      aria-disabled={stopping}
      onClick={onStop}
      className={cn(ACTION, 'text-ink-secondary aria-disabled:text-muted-foreground')}
    >
      {stopping ? 'Stopping' : 'Stop'}
    </Button>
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
      className={cn(ACTION, 'text-accent-ink hover:text-foreground')}
    >
      Open
    </Button>
  );
}

function ItemStatus({ item, now }: { item: StripItem; now: number }) {
  const { entry, needsYou, queued } = item;
  const label = needsYou ? 'needs you' : queued ? 'queued' : formatElapsed(entry.startedAt, now);
  return (
    <span
      className={cn(
        'pointer-events-none whitespace-nowrap text-right tabular-nums',
        needsYou ? 'font-medium text-warning' : 'text-muted-foreground',
      )}
    >
      {label}
    </span>
  );
}

function ItemRow({ item, chatId, adapterId, now, trailing, hidden }: ItemRowProps) {
  const { entry, needsYou } = item;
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
      className={cn(ROW, 'relative isolate col-span-full grid grid-cols-subgrid')}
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
      <ItemStatus item={item} now={now} />
      {trailing && <span className="pointer-events-none contents [&_button]:pointer-events-auto">{trailing}</span>}
    </div>
  );
}

function FoldToggle({
  open,
  label,
  testId,
  onClick,
}: {
  open: boolean;
  label: string;
  testId: string;
  onClick: () => void;
}) {
  return (
    <ComposerHint label={label}>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        data-testid={testId}
        aria-expanded={open}
        aria-label={label}
        onClick={onClick}
        className={TOGGLE}
      >
        <ChevronDown className={cn('size-3', open && 'rotate-180')} />
      </Button>
    </ComposerHint>
  );
}

function SummaryRow({ items, onExpand }: { items: StripItem[]; onExpand: () => void }) {
  const { running, waiting } = stripSummary(items);
  const label = `Show ${items.length} ongoing item${items.length === 1 ? '' : 's'}`;
  return (
    <div role="listitem" data-testid="composer-activity-summary" className={cn(ROW, 'flex gap-1.5')}>
      <span className="min-w-0 flex-1 truncate text-muted-foreground">
        {running || waiting ? 'Also ongoing' : `Also ongoing · ${items.length} queued`}
      </span>
      {running && (
        <span className="flex shrink-0 items-center gap-1 text-muted-foreground tabular-nums">{running}</span>
      )}
      {running && waiting && <span className="text-muted-foreground">·</span>}
      {waiting && <span className="shrink-0 font-medium text-warning">{waiting}</span>}
      <FoldToggle open={false} label={label} testId="composer-activity-gate-toggle" onClick={onExpand} />
    </div>
  );
}

export function ActivityStrip() {
  const { entries, chatId, adapterId, now } = useActivityEntries();
  const stalled = useTurnStalled();
  const gates = useGateQueue();
  const collapsed = useUiPrefs((s) => s.activityStripCollapsed);
  const setCollapsed = useUiPrefs((s) => s.setActivityStripCollapsed);
  // The request whose strip the user unfolded: the next one starts folded again.
  const [expandedFor, setExpandedFor] = useState<string | null>(null);

  const front = gates.front;
  const all = stripItems(entries, gates.waitingCalls).filter(
    ({ entry }) => front?.from == null || !front.from.matches(entry),
  );
  if (chatId == null || (!stalled && all.length === 0)) return null;
  const stalledLabel = stalled && (
    <span className="shrink-0 text-warning" data-testid="composer-activity-stalled">
      No activity from Codex for 10 min
    </span>
  );

  const rowProps = { chatId, adapterId, now };
  if (front != null && expandedFor !== front.entry.requestId) {
    return (
      <div className={TOP_STRIP} data-testid="composer-activity-strip">
        {stalledLabel}
        <div role="list" aria-label="Ongoing work" className="min-w-0 flex-1">
          <SummaryRow items={all} onExpand={() => setExpandedFor(front.entry.requestId)} />
        </div>
      </div>
    );
  }

  const folded = front == null && collapsed && all.length > 1;
  const shown = folded ? all.slice(0, 1) : all;
  const hidden = all.length - shown.length;
  const toggle =
    front != null ? (
      <FoldToggle
        open
        label="Collapse to one line"
        testId="composer-activity-gate-toggle"
        onClick={() => setExpandedFor(null)}
      />
    ) : all.length > 1 ? (
      <FoldToggle
        open={!folded}
        label={folded ? `Show all ${all.length} ongoing items` : 'Collapse to one row'}
        testId="composer-activity-toggle"
        onClick={() => setCollapsed(!collapsed)}
      />
    ) : null;

  return (
    <div className={TOP_STRIP} data-testid="composer-activity-strip">
      {stalledLabel}
      {/* Six rows of height, then it scrolls (K4). */}
      <div
        role="list"
        aria-label="Ongoing work"
        className={cn(
          'grid max-h-42 min-w-0 flex-1 auto-rows-min gap-x-2 overflow-y-auto',
          toggle ? 'grid-cols-[auto_minmax(0,1fr)_auto_auto_auto]' : 'grid-cols-[auto_minmax(0,1fr)_auto_auto]',
        )}
      >
        {shown.map((item, index) => (
          <ItemRow
            key={item.entry.id}
            item={item}
            {...rowProps}
            hidden={folded ? hidden : undefined}
            trailing={index === 0 ? toggle : toggle && <span aria-hidden className="size-6 shrink-0" />}
          />
        ))}
      </div>
    </div>
  );
}
