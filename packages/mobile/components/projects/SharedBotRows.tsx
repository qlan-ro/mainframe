import { Fragment } from 'react';
import { Users } from 'lucide-react-native';
import type { SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import type { BotSessionSummary } from '@qlan-ro/mainframe-client-core/api/shared-bot-types';
import { openScreen } from '../../lib/open-screen';
import { useSharedSessions } from '../../hooks/useSharedBots';
import { personName, type SharedProject } from '../../lib/shared-bots/directory';
import { Divider } from '../ui/group';
import { ListRow } from './ListRow';

function open(entry: SharedProject, bot: SharedBot, sessionId?: string) {
  const { id: projectId, membershipId } = entry.project;
  openScreen({
    pathname: '/shared-bot',
    params: { projectId, membershipId, botId: bot.id, ...(sessionId ? { sessionId } : {}) },
  });
}

function sessionDetail(entry: SharedProject, session: BotSessionSummary) {
  const mine = session.membershipId === entry.project.membershipId;
  const kind = session.kind === 'consult' ? 'Consult' : 'Conversation';
  return mine
    ? `${kind} · Started by you`
    : `${kind} · Started by ${personName(entry, session.membershipId)} · Read only`;
}

/** Only a list that was read can say that there is no conversation yet. */
function ownDetail(sessions: BotSessionSummary[] | undefined, mine: string) {
  if (!sessions) return 'Shared bot';
  const own = sessions.some((s) => s.kind === 'direct' && s.membershipId === mine);
  return own ? 'Shared bot · Your conversation' : 'Shared bot · Start your conversation';
}

/** One shared bot: your own conversation with it, then the ones others started. */
export function SharedBotRows({ entry, bot }: { entry: SharedProject; bot: SharedBot }) {
  const { sessions, offline } = useSharedSessions(entry, bot);
  const warning = offline ? 'Offline' : undefined;
  const mine = entry.project.membershipId;
  const others = (sessions ?? []).filter((s) => s.kind !== 'direct' || s.membershipId !== mine);
  const base = `shared-bot-${entry.project.id}-${bot.id}`;
  const row = { icon: Users, title: bot.name, context: entry.project.name };
  return (
    <>
      <ListRow
        {...row}
        testID={base}
        warning={warning}
        detail={ownDetail(sessions, mine)}
        onPress={() => open(entry, bot)}
      />
      {others.map((session) => (
        <Fragment key={session.id}>
          <Divider />
          <ListRow
            {...row}
            testID={`${base}-session-${session.id}`}
            warning={warning}
            detail={sessionDetail(entry, session)}
            onPress={() => open(entry, bot, session.id)}
          />
        </Fragment>
      ))}
    </>
  );
}

/** What a removed bot left to read, under a line of its own. Nothing for a bot nobody talked to. */
export function RemovedBotRows({ entry, bot }: { entry: SharedProject; bot: SharedBot }) {
  const { sessions = [], offline } = useSharedSessions(entry, bot);
  return sessions.map((session) => (
    <Fragment key={session.id}>
      <Divider />
      <ListRow
        icon={Users}
        title={bot.name}
        context={entry.project.name}
        testID={`removed-bot-${bot.id}-session-${session.id}`}
        warning={offline ? 'Offline' : undefined}
        detail={`Removed · ${sessionDetail(entry, session)}`}
        onPress={() => open(entry, bot, session.id)}
      />
    </Fragment>
  ));
}
