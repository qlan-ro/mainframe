import { FadeLabel } from '@/components/ui/fade-label';
import { Spinner } from '@/components/ui/spinner';
import type { SessionCustom } from './view-model/chat-to-thread-custom';
/**
 * The row's one trailing value (L3): what the chat is doing, otherwise where
 * it went, whose it is or its time. A status takes the time's place, so the right edge is the only
 * thing to scan. While the hints show, the ⌘N that opens the row takes its place.
 *
 * No count and no Unattended mark: those live in the composer.
 */
import type { ReactNode } from 'react';
import { MEMBER_LINK } from '@qlan-ro/mainframe-client-core/api/person-handoffs';
import { limitStop, limitWord } from '@qlan-ro/mainframe-client-core/sessions/view-model/session-stop';
import type { MovedTo } from '@qlan-ro/mainframe-types';
import { ClockIcon, PencilIcon } from 'lucide-react';
import { ShortcutIndexBadge } from '@/features/shortcuts/ShortcutIndexBadge';
import { StateIcon } from '../shared/StateWord';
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
  stoppedBy?: SessionCustom['stoppedBy'];
  /** It holds a message that was not sent. */
  unsent?: boolean;
  offline: boolean;
  updatedAt: number;
  /** Whose chat it is, when it is someone else's. */
  person?: string;
  /** Where the chat went, for an original that is still listed. */
  moved?: MovedTo;
  projectId?: string;
  /** The title says that it runs, unless the person asked for less motion. */
  runsInTitle?: boolean;
}

// 12 steps a second: a smooth sweep repaints every running title on every frame.
const RUNNING_TITLE = 'shimmer [animation-timing-function:steps(24)] motion-reduce:shimmer-none';

/** The shimmer of a running chat's title. A chat that moves or can't be reached has none. */
export const runningTitle = ({ state, offline, move }: Pick<ValueProps, 'state' | 'offline' | 'move'>) =>
  state === 'running' && !offline && !move ? RUNNING_TITLE : undefined;

interface SessionRowTrailingProps extends ValueProps {
  rowKey: string;
  /** What the pointed-at row can do, while somebody does. */
  actions?: ReactNode;
}

/** The actions take the time's place, and stand beside anything else. */
export function SessionRowTrailing({ actions, ...props }: SessionRowTrailingProps) {
  const { offline, state, move, moved, person, stoppedBy, runsInTitle } = props;
  const runs = runsInTitle && runningTitle(props);
  const time = !offline && state === 'idle' && !move && !moved && !person && stoppedBy?.by !== 'limit';
  if (time && actions) return <span className="-mr-1.25 flex min-w-8.25 shrink-0 justify-end">{actions}</span>;
  return (
    <>
      {actions}
      <Trailing {...props} aside={!!actions && !!runs} />
    </>
  );
}

function Trailing({ rowKey, aside, ...given }: Omit<SessionRowTrailingProps, 'actions'> & { aside: boolean }) {
  const value: ValueProps = given.move === 'stopped' ? { ...given, state: 'needs-you' } : given;
  const hint = useRowHint(rowKey);
  if (hint != null) return <ShortcutIndexBadge index={hint} data-testid="sessions-row-hint" />;
  return (
    <span
      data-testid="sessions-row-status"
      data-status={value.offline ? 'offline' : value.state}
      className={cn(
        'flex h-4 max-w-[40%] min-w-7 shrink-0 items-center justify-end text-meta/[1.45] text-muted-foreground',
        'group-data-active/menu-item:text-sidebar-foreground/80',
        'group-data-in-workspace/menu-button:text-sidebar-foreground/80',
        aside && 'motion-safe:sr-only',
      )}
    >
      <Value {...value} />
    </span>
  );
}

function Value(value: ValueProps) {
  const { move, waitingReason, failed, state, offline, updatedAt, person, moved, projectId = '' } = value;
  const now = useNow();
  const limit = limitStop(value.stoppedBy, now);
  const time = (
    <span data-testid="sessions-row-relative-time" className="tabular-nums">
      {Number.isFinite(updatedAt) && formatCompactTime(updatedAt, now)}
    </span>
  );
  if (move === 'moving') return <Moving />;
  // What an unreachable worker last said is not what happens there now.
  if (offline)
    return (
      <>
        {time}
        <span className="sr-only">, offline</span>
      </>
    );
  if (state === 'running') {
    const ring = cn('mx-px size-3', value.runsInTitle && 'motion-safe:hidden');
    return <Glyph label="Running" icon={<Spinner aria-hidden className={ring} />} />;
  }
  if (state === 'needs-you') return <StateIcon state={waitingReason ?? 'needs-you'} />;
  if (limit) return <Limit word={limitWord(limit, now)} byItself={limit.byItself} />;
  if (failed && state === 'unread') return <StateIcon state="failed" />;
  if (state === 'unread')
    return <Glyph label="Unread" icon={<span aria-hidden className="mx-[3px] size-2 rounded-full bg-accent-fill" />} />;
  if (moved?.to.startsWith(MEMBER_LINK)) return <Holder projectId={projectId} link={moved.to} />;
  if (moved) return <Moving />;
  if (person) return <FadeLabel>{person}</FadeLabel>;
  if (!value.unsent) return time;
  // The open session shows the text itself.
  return (
    <>
      <span className="group-data-active/menu-item:hidden">
        <Glyph label="Unsent message" icon={<PencilIcon aria-hidden className="size-3" />} />
      </span>
      <span className="hidden group-data-active/menu-item:block">{time}</span>
    </>
  );
}

/** A chat at its usage limit: a clock and when it goes on, or that it waits for the person. */
function Limit({ word, byItself }: { word: string; byItself: boolean }) {
  return (
    <span
      data-testid="sessions-row-limit"
      className={cn('flex items-center gap-1 whitespace-nowrap tabular-nums', !byItself && 'text-fail')}
    >
      {byItself && <ClockIcon aria-hidden className="size-3" />}
      {byItself && <span className="sr-only">{'Continues '}</span>}
      {byItself ? word.replace(/^(at|on) /, '') : word}
    </span>
  );
}

const Moving = () => <span data-testid="sessions-row-moved">Moving</span>;

/** Who has a chat this person handed over. */
function Holder({ projectId, link }: { projectId: string; link: string }) {
  const name = useHolder(projectId, link);
  return <FadeLabel data-testid="sessions-row-holder">{name ? `With ${name}` : 'Handed off'}</FadeLabel>;
}

function Glyph({ label, icon }: { label: string; icon: ReactNode }) {
  return (
    <>
      {icon}
      <span className="sr-only">{label}</span>
    </>
  );
}
