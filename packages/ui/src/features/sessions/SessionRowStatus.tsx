import type { SessionCustom } from './view-model/chat-to-thread-custom';
import { WaitingSession } from './WaitingSession';
/**
 * The row's one trailing value (L3): what the chat is doing, otherwise where
 * it went, whose it is or its time. A status takes the time's place, so the right edge is the only
 * thing to scan. While the hints show, the ⌘N that opens the row takes its place.
 *
 * No count and no Unattended mark: those live in the composer.
 */
import type { ReactNode } from 'react';
import { MEMBER_LINK } from '@qlan-ro/mainframe-client-core/api/person-handoffs';
import type { MovedTo } from '@qlan-ro/mainframe-types';
import { CloudOffIcon, Loader2Icon } from 'lucide-react';
import { ShortcutIndexBadge } from '@/features/shortcuts/ShortcutIndexBadge';
import { StateWord } from '../shared/StateWord';
import { cn } from '@/lib/utils';
import { useNow } from '@/lib/use-now';
import type { ChatState } from '../projects/project-tree';
import type { MoveMark } from '../session-moves/moves';
import { useHolder } from '../session-moves/use-members';
import { formatCompactTime } from './compact-time';
import { useRowHint } from './sidebar/row-order';

interface ValueProps {
  waitingReason?: SessionCustom['waitingReason'];
  /** A hand-off to another worker that this app carries out, or that stopped. */
  move?: MoveMark;
  state: ChatState;
  failed?: boolean;
  offline: boolean;
  updatedAt: number;
  /** Whose chat it is, when it is someone else's. */
  person?: string;
  /** Where the chat went, for an original that is still listed. */
  moved?: MovedTo;
  projectId?: string;
}

interface SessionRowTrailingProps extends ValueProps {
  rowKey: string;

  yieldsToActions?: boolean;
}

export function SessionRowTrailing({ rowKey, yieldsToActions = false, ...given }: SessionRowTrailingProps) {
  const value: ValueProps = given.move === 'stopped' ? { ...given, state: 'needs-you' } : given;
  const hint = useRowHint(rowKey);
  if (hint != null) return <ShortcutIndexBadge index={hint} data-testid="sessions-row-hint" />;
  if (yieldsToActions && !value.offline && value.state === 'idle' && !value.move && !value.moved && !value.person)
    return null;
  return (
    <span
      data-testid="sessions-row-status"
      data-status={value.offline ? 'offline' : value.state}
      className={cn(
        'flex h-4 max-w-[40%] min-w-4 shrink-0 items-center justify-end text-meta/[1.45] text-muted-foreground',
        'group-data-active/menu-item:text-sidebar-foreground/80',
        'group-data-in-workspace/menu-button:text-sidebar-foreground/80',
      )}
    >
      <Value {...value} />
    </span>
  );
}

function Value({ move, waitingReason, failed, state, offline, updatedAt, person, moved, projectId = '' }: ValueProps) {
  const now = useNow();
  if (move === 'moving') return <Moving />;
  if (offline) return <Glyph label="Offline" icon={<CloudOffIcon aria-hidden />} />;
  if (state === 'running')
    return (
      <Glyph
        label="Running"
        icon={<Loader2Icon aria-hidden className="animate-spin text-live motion-reduce:animate-none" />}
      />
    );
  if (state === 'needs-you') return <WaitingSession waitingReason={waitingReason} updatedAt={updatedAt} />;
  if (failed && state === 'unread') return <StateWord state="failed" />;
  if (state === 'unread')
    return <Glyph label="Unread" icon={<span aria-hidden className="mx-1 size-2 rounded-full bg-accent-fill" />} />;
  if (moved?.to.startsWith(MEMBER_LINK)) return <Holder projectId={projectId} link={moved.to} />;
  if (moved) return <Moving />;
  if (person) return <span className="truncate">{person}</span>;
  return (
    <span data-testid="sessions-row-relative-time" className="tabular-nums">
      {Number.isFinite(updatedAt) && formatCompactTime(updatedAt, now)}
    </span>
  );
}

const Moving = () => <span data-testid="sessions-row-moved">Moving</span>;

/** Who has a chat this person handed over. */
function Holder({ projectId, link }: { projectId: string; link: string }) {
  const name = useHolder(projectId, link);
  return (
    <span data-testid="sessions-row-holder" className="truncate">
      {name ? `With ${name}` : 'Handed off'}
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
