import { CircleAlert, MessageCircle } from 'lucide-react';
import { useAui } from '@assistant-ui/react';
import { useNow } from '@/lib/use-now';
import { useAdaptersStore } from '@/store/adapters';
import { useUnreadStore } from '@/store/unread-store';
import { formatCompactTime } from '../../sessions/compact-time';
import type { SessionItem } from '../../sessions/view-model/chat-to-thread-custom';
import { sessionStatus } from '../../sessions/view-model/session-status';
import { StateWord } from '../../shared/StateWord';
import { useProjects } from '../../sessions/use-projects';
import { OverviewList } from './OverviewSection';
import { OverviewRow, projectLane, type Lane } from './OverviewRow';
import { takeTurn } from '@/features/sessions/navigation-turn';

const idOf = (session: SessionItem) => session.remoteId ?? session.id;

const newestFailedFirst = (a: SessionItem, b: SessionItem) =>
  Number(!!b.custom.failedAt) - Number(!!a.custom.failedAt) || b.custom.updatedAt - a.custom.updatedAt;

/** The sessions that ended since the person last looked at them. */
export function useEndedSessions(sessions: readonly SessionItem[]) {
  const unread = useUnreadStore((s) => s.unread);
  return sessions.filter((s) => sessionStatus(s.custom) === 'idle' && unread.has(idOf(s))).sort(newestFailedFirst);
}

/** The project's sessions that work now, and those that failed or answered since the person looked. */
export function useProjectSessionGroups(sessions: readonly SessionItem[]) {
  const unread = useUnreadStore((s) => s.unread);
  const running = sessions.filter((s) => sessionStatus(s.custom) === 'running');
  const finished = sessions
    .filter((s) => sessionStatus(s.custom) === 'idle' && (s.custom.failedAt || unread.has(idOf(s))))
    .sort(newestFailedFirst);
  return { running, finished };
}

interface Props {
  sessions: readonly SessionItem[];
  /** Finished sessions say how they ended and carry the unread mark. */
  finished?: boolean;
  /** Names each session's project instead of the time, for a list that spans several. */
  projectName?: (projectId: string) => string | undefined;
}

/** What came out of a session: why it failed, or its result in a sentence. */
function outcomeOf({ failedAt, failureReason, stoppedBy, outcome }: SessionItem['custom'], agent: string) {
  if (!failedAt) return { text: outcome?.replace(/\.$/, '') ?? `${agent} answered` };
  const limit = stoppedBy?.by === 'limit' && failureReason;
  return limit ? { text: failureReason } : { failed: 'Failed', text: failureReason ?? '' };
}

function SessionRow({ session, finished, projectName }: Omit<Props, 'sessions'> & { session: SessionItem }) {
  const { title, custom } = session;
  const aui = useAui();
  const now = useNow();
  const unread = useUnreadStore((s) => s.unread.has(idOf(session)));
  const agent = useAdaptersStore((s) => s.byId[custom.adapterId]?.name) ?? custom.adapterId;
  const outcome: Lane = finished
    ? { id: 'outcome', ...outcomeOf(custom, agent), className: 'w-80 text-left' }
    : { id: 'outcome', text: agent, className: 'max-w-36' };
  const ended = custom.failedAt ? <CircleAlert aria-hidden className="text-fail" /> : <MessageCircle aria-hidden />;
  return (
    <OverviewRow
      testId={'project-session-' + session.id}
      icon={finished ? ended : <StateWord state="working" />}
      title={title || 'Untitled session'}
      unread={finished && !projectName ? unread : undefined}
      lanes={[
        outcome,
        projectName
          ? projectLane(projectName(custom.projectId) ?? '')
          : { id: 'time', text: formatCompactTime(custom.updatedAt, now), className: 'w-10' },
      ]}
      stacked={finished}
      onOpen={() => {
        takeTurn();
        aui.threads.switchToThread(idOf(session));
      }}
    />
  );
}

export function SessionRows({ sessions, ...row }: Props) {
  if (!sessions.length) return null;
  return (
    <ul>
      {sessions.map((session) => (
        <SessionRow key={session.id} session={session} {...row} />
      ))}
    </ul>
  );
}

/** Every project's sessions that ended unseen, failed ones first. */
export function EndedSessions({ sessions }: { sessions: readonly SessionItem[] }) {
  const { projects } = useProjects();
  const projectName = (id: string) => projects.find((project) => project.id === id)?.name;
  return (
    <OverviewList label="Sessions that ended" testId="ended-sessions" items={sessions}>
      {(session) => <SessionRow key={session.id} session={session} finished projectName={projectName} />}
    </OverviewList>
  );
}
