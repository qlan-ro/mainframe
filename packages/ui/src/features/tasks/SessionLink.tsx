import { MessageSquare } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';
import { SectionHeader } from '@/components/ui/section-header';
import { openSessionById } from '@/lib/session-nav';
import { mfToast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { useNow } from '@/lib/use-now';
import { useUnreadStore } from '@/store/unread-store';
import { formatCompactTime } from '../sessions/compact-time';
import { useThreadItems } from '../sessions/runtime/use-thread-items';
import { threadItemsToSessionItems } from '../sessions/view-model/chat-to-thread-custom';
import { sessionStatus } from '../sessions/view-model/session-status';
import { StateWord } from '../shared/StateWord';
import { useSessionRequest } from './use-session-request';

function useTaskSession(id: string) {
  const entry = useThreadItems().find((item) => item.remoteId === id);
  const item = entry && threadItemsToSessionItems([entry])[0];
  const request = useSessionRequest(id, item?.custom);
  const unread = useUnreadStore((s) => s.unread.has(id));
  const now = useNow();
  const status = item?.custom && sessionStatus(item.custom);
  const state =
    status === 'running'
      ? ('working' as const)
      : status === 'needs-you'
        ? (request.state ?? ('needs-you' as const))
        : request.failed
          ? ('failed' as const)
          : undefined;
  return {
    title: item?.title,
    state,
    unread: !state && unread,
    time: item && formatCompactTime(item.custom.updatedAt, now),
  };
}

function NewReply() {
  return (
    <span className="flex items-center gap-1.5 text-meta">
      <span aria-hidden className="size-2 shrink-0 rounded-full bg-accent-fill" />
      New reply
    </span>
  );
}

function openSession(id: string, close?: () => void) {
  if (openSessionById(id)) close?.();
  else mfToast.error('Couldn’t open this session');
}

/** How a task's session is doing. A card also says since when, and turns that into "Open" under the pointer. */
export function SessionLink({ id, timed = false }: { id: string; timed?: boolean }) {
  const { state, unread, time } = useTaskSession(id);
  const told = state || unread;
  return (
    <Button
      variant="ghost"
      size="xs"
      className="group/session"
      data-session-link=""
      data-testid={`task-open-session-${id}`}
      onClick={(event) => {
        event.stopPropagation();
        openSession(id);
      }}
    >
      {state ? <StateWord state={state} /> : unread ? <NewReply /> : 'Open session'}
      {timed && time && (
        <span className="grid justify-items-end font-normal text-muted-foreground tabular-nums *:col-start-1 *:row-start-1">
          <span className={cn(told && 'group-hover/session:invisible group-focus-visible/session:invisible')}>
            {time}
          </span>
          {told && (
            <span
              aria-hidden
              className="invisible font-medium text-accent-ink group-hover/session:visible group-focus-visible/session:visible"
            >
              Open
            </span>
          )}
        </span>
      )}
    </Button>
  );
}

function SessionRow({ id, close }: { id: string; close?: () => void }) {
  const { title, state, unread, time } = useTaskSession(id);
  return (
    <li>
      <button
        type="button"
        data-testid={`task-open-session-${id}`}
        className="-mx-2 flex min-h-7.5 w-[calc(100%+1rem)] items-center gap-2.5 rounded-md px-2 text-left text-body outline-none hover:bg-sidebar-accent focus-visible:focus-line-inset"
        onClick={() => openSession(id, close)}
      >
        <span className="flex w-4 shrink-0 justify-center">
          {state === 'working' ? (
            <StateWord state="working" />
          ) : (
            <MessageSquare aria-hidden className="size-4 text-muted-foreground" />
          )}
        </span>
        <FadeLabel className="flex-1">{title || 'Open session'}</FadeLabel>
        {state && state !== 'working' && <StateWord state={state} />}
        {unread && <NewReply />}
        <span className="shrink-0 text-meta text-muted-foreground tabular-nums">{time}</span>
      </button>
    </li>
  );
}

interface TaskSessionListProps {
  ids?: readonly string[];
  /** Set on a team's task, which its other members see without this list. */
  shared?: boolean;
  close?: () => void;
}

/** The sessions started for the task that is open. */
export function TaskSessionList({ ids, shared = false, close }: TaskSessionListProps) {
  if (!ids?.length) return null;
  return (
    <section data-testid="task-sessions">
      <SectionHeader
        className="p-0"
        trailing={shared && <span className="text-meta font-normal">Only you see these</span>}
      >
        Sessions
      </SectionHeader>
      <ul className="pt-1">
        {ids.map((id) => (
          <SessionRow key={id} id={id} close={close} />
        ))}
      </ul>
    </section>
  );
}
