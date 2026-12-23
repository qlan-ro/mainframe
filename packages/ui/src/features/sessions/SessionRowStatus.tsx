/**
 * The row's one trailing value (L3): what the chat is doing, otherwise that it
 * moved away, whose it is or its time. A status takes the time's place, so the right edge is the only
 * thing to scan. While the hints show, the ⌘N that opens the row takes its place.
 *
 * No count and no Unattended mark: those live in the composer.
 */
import type { ReactNode } from 'react';
import { CircleAlertIcon, CloudOffIcon, Loader2Icon } from 'lucide-react';
import { ShortcutIndexBadge } from '@/features/shortcuts/ShortcutIndexBadge';
import { cn } from '@/lib/utils';
import { useNow } from '@/lib/use-now';
import type { ChatState } from '../projects/project-tree';
import { formatCompactTime } from './compact-time';
import { useRowHint } from './sidebar/row-order';

interface ValueProps {
  state: ChatState;
  offline: boolean;
  updatedAt: number;
  /** Whose chat it is, when it is someone else's. */
  person?: string;
  /** It carries on in a copy on another worker. */
  moved?: boolean;
}

interface SessionRowTrailingProps extends ValueProps {
  rowKey: string;
  /** The hover actions are up: on a narrow row the value leaves the screen for them. */
  yieldsToActions?: boolean;
}

export function SessionRowTrailing({ rowKey, yieldsToActions = false, ...value }: SessionRowTrailingProps) {
  const hint = useRowHint(rowKey);
  if (hint != null) return <ShortcutIndexBadge index={hint} data-testid="sessions-row-hint" />;
  return (
    <span
      data-testid="sessions-row-status"
      data-status={value.offline ? 'offline' : value.state}
      className={cn(
        'flex h-4 max-w-[40%] min-w-4 shrink-0 items-center justify-end text-meta/[1.45] text-muted-foreground',
        'group-data-active/menu-item:text-sidebar-foreground/80',
        'group-data-in-workspace/menu-button:text-sidebar-foreground/80',
        yieldsToActions && '@max-[216px]/row:sr-only @max-[216px]/row:min-w-0',
      )}
    >
      <Value {...value} />
    </span>
  );
}

function Value({ state, offline, updatedAt, person, moved }: ValueProps) {
  const now = useNow();
  if (offline) return <Glyph label="Offline" icon={<CloudOffIcon aria-hidden />} />;
  if (state === 'running')
    return (
      <Glyph
        label="Running"
        icon={<Loader2Icon aria-hidden className="animate-spin text-live motion-reduce:animate-none" />}
      />
    );
  if (state === 'needs-you')
    return <Glyph label="Needs you" icon={<CircleAlertIcon aria-hidden className="text-warning" />} />;
  if (state === 'unread')
    return <Glyph label="Unread" icon={<span aria-hidden className="mx-1 size-2 rounded-full bg-accent-fill" />} />;
  if (moved) return <span data-testid="sessions-row-moved">Moved</span>;
  if (person) return <span className="truncate">{person}</span>;
  return (
    <span data-testid="sessions-row-relative-time" className="tabular-nums">
      {Number.isFinite(updatedAt) && formatCompactTime(updatedAt, now)}
    </span>
  );
}

function Glyph({ label, icon }: { label: string; icon: ReactNode }) {
  return (
    <>
      {icon}
      <span className="sr-only">{label}</span>
    </>
  );
}
