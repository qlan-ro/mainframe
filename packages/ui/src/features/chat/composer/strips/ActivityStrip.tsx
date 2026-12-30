'use client';

/**
 * The session's ongoing work, above the card (K4, K5). Every item is a row;
 * a chevron folds them to one, and the choice is remembered. While a request
 * shows above the composer the strip steps back to one line and leaves out
 * the item being answered (K10).
 */
import { FadeLabel } from '@/components/ui/fade-label';
import { useContext, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useLowDisk } from '@/features/disk/use-low-disk';
import { useChatComputer } from '@/features/computer-use/use-computer';
import { useTurnStalled } from '../../runtime/use-turn-stalled';
import { useActivityEntries } from '@/features/session-panel/use-activity-entries';
import { MainColumnContext } from '@/features/session-panel/main-column';
import { shownSide, useRightColumn } from '@/store/right-column';
import { useUiPrefs } from '@/store/ui-prefs';
import { useGateQueue } from '../../gates/use-gate-queue';
import { ComposerHint } from '../composer-card-context';
import { stripItems, stripSummary, type StripItem } from './activity-strip-model';
import { ItemRow } from './ActivityRow';
import { CatchUpRow, useUnusedChat } from './CatchUpRow';
import { ComputerRow } from './ComputerRow';
import { DiskRow } from './DiskRow';
import { StoppedRow, useStoppedChat } from './StoppedRow';
import { STRIP_COLUMNS, STRIP_ROW, TOP_STRIP } from './strip-chrome';

const TOGGLE =
  'size-6 shrink-0 rounded-sm text-muted-foreground hover:bg-sidebar-accent aria-expanded:bg-transparent aria-expanded:text-muted-foreground dark:hover:bg-sidebar-accent';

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
    <div
      role="listitem"
      data-testid="composer-activity-summary"
      className={cn(STRIP_ROW, 'col-span-full flex gap-1.5')}
    >
      <FadeLabel className="flex-1 text-muted-foreground">
        {running || waiting ? 'Also ongoing' : `Also ongoing · ${items.length} queued`}
      </FadeLabel>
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
  const computer = useChatComputer(chatId);
  const stopped = useStoppedChat();
  const lowDisk = useLowDisk();
  const stalled = useTurnStalled();
  const gates = useGateQueue();
  const quiet = useUnusedChat();
  const unused = gates.front == null ? quiet : null;
  const collapsed = useUiPrefs((s) => s.activityStripCollapsed);
  const setCollapsed = useUiPrefs((s) => s.setActivityStripCollapsed);
  // The request whose strip the user unfolded: the next one starts folded again.
  const [expandedFor, setExpandedFor] = useState<string | null>(null);

  const front = gates.front;
  const inColumn = useContext(MainColumnContext);
  const listed = useUiPrefs((s) => !s.sessionPanelHiddenSections.includes('activity'));
  // The panel lists the same work.
  const inPanel = useRightColumn(shownSide) === 'session' && inColumn && listed && front == null;
  const all = (inPanel ? [] : stripItems(entries, gates.waitingCalls)).filter(
    ({ entry }) => front?.from == null || !front.from.matches(entry),
  );
  if (chatId == null || (!stalled && !lowDisk && !stopped && !unused && !computer.notice && all.length === 0))
    return null;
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
        <div role="list" aria-label="Ongoing work" className={cn(STRIP_COLUMNS, 'flex-1')}>
          {lowDisk && <DiskRow {...lowDisk} />}
          {stopped && <StoppedRow {...stopped} />}
          <ComputerRow chatId={chatId} computer={computer} />
          {all.length > 0 && <SummaryRow items={all} onExpand={() => setExpandedFor(front.entry.requestId)} />}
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
          STRIP_COLUMNS,
          'max-h-42 flex-1 overflow-y-auto',
          toggle && 'grid-cols-[auto_minmax(0,1fr)_auto_auto_auto]',
        )}
      >
        {lowDisk && <DiskRow {...lowDisk} />}
        {stopped && <StoppedRow {...stopped} />}
        {unused && <CatchUpRow {...unused} />}
        <ComputerRow chatId={chatId} computer={computer} />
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
