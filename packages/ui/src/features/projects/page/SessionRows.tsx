import { CircleAlert, MessageCircle } from 'lucide-react';
import { useAui } from '@assistant-ui/react';
import { useNow } from '@/lib/use-now';
import { useAdaptersStore } from '@/store/adapters';
import { useUnreadStore } from '@/store/unread-store';
import { formatCompactTime } from '../../sessions/compact-time';
import type { SessionItem } from '../../sessions/view-model/chat-to-thread-custom';
import { sessionStatus } from '../../sessions/view-model/session-status';
import { StateWord } from '../../shared/StateWord';
import { OverviewRow, type Lane } from './OverviewRow';
import { takeTurn } from '@/features/sessions/navigation-turn';

const idOf = (session: SessionItem) => session.remoteId ?? session.id;

/** The project's sessions that work now, and those that failed or answered since the person looked. */
export function useProjectSessionGroups(sessions: readonly SessionItem[]) {
  const unread = useUnreadStore((s) => s.unread);
  const running = sessions.filter((s) => sessionStatus(s.custom) === 'running');
  const finished = sessions
    .filter((s) => sessionStatus(s.custom) === 'idle' && (s.custom.failedAt || unread.has(idOf(s))))
    .sort(
      (a, b) => Number(!!b.custom.failedAt) - Number(!!a.custom.failedAt) || b.custom.updatedAt - a.custom.updatedAt,
    );
  return { running, finished };
}

interface Props {
  sessions: readonly SessionItem[];
  /** Finished sessions say how they ended and carry the unread mark. */
  finished?: boolean;
}

export function SessionRows({ sessions, finished = false }: Props) {
  const aui = useAui();
  const now = useNow();
  const unread = useUnreadStore((s) => s.unread);
  const providers = useAdaptersStore((s) => s.byId);
  if (!sessions.length) return null;
  function outcome({ custom }: SessionItem): Lane {
    const agent = providers[custom.adapterId]?.name ?? custom.adapterId;
    if (finished && custom.failedAt) return { id: 'outcome', text: 'Failed', className: 'max-w-36 text-fail' };
    return { id: 'outcome', text: finished ? `${agent} answered` : agent, className: 'max-w-36' };
  }
  function icon({ custom }: SessionItem) {
    if (!finished) return <StateWord state="working" />;
    return custom.failedAt ? <CircleAlert aria-hidden className="text-fail" /> : <MessageCircle aria-hidden />;
  }
  return (
    <ul>
      {sessions.map((session) => (
        <OverviewRow
          key={session.id}
          testId={'project-session-' + session.id}
          icon={icon(session)}
          title={session.title || 'Untitled session'}
          unread={finished ? unread.has(idOf(session)) : undefined}
          lanes={[
            outcome(session),
            { id: 'time', text: formatCompactTime(session.custom.updatedAt, now), className: 'w-10' },
          ]}
          onOpen={() => {
            takeTurn();
            aui.threads.switchToThread(idOf(session));
          }}
        />
      ))}
    </ul>
  );
}
