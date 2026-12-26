import { Fragment } from 'react';
import type { SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import type { BotSessionSummary } from '@qlan-ro/mainframe-client-core/api/shared-bot-types';
import { stateWord } from '../../lib/session-list';
import { openScreen } from '../../lib/open-screen';
import { useSharedSessions } from '../../hooks/useSharedBots';
import { personName, type SharedProject } from '../../lib/shared-bots/directory';
import { Divider } from '../ui/group';
import { ListRow } from './ListRow';

export function openSharedBot(entry: SharedProject, bot: SharedBot, sessionId?: string) {
  const { id: projectId, membershipId } = entry.project;
  openScreen({
    pathname: '/shared-bot',
    params: { projectId, membershipId, botId: bot.id, ...(sessionId ? { sessionId } : {}) },
  });
}

type BotRow = { entry: SharedProject; bot: SharedBot; worker?: string };

function sessionDetail(entry: SharedProject, session: BotSessionSummary) {
  const mine = session.membershipId === entry.project.membershipId;
  const kind = session.kind === 'consult' ? 'Consult' : 'Conversation';
  return mine
    ? `${kind} · Started by you`
    : `${kind} · Started by ${personName(entry, session.membershipId)} · Read only`;
}

function ownDetail(loaded: boolean, own: BotSessionSummary | undefined, offline: boolean) {
  if (!loaded) return { detail: 'Shared bot' };
  const detail = own ? 'Shared bot · Your conversation' : 'Shared bot · Start your conversation';
  if (offline || own?.waiting) return { detail, shortDetail: '' };
  if (own?.running) return { detail, shortDetail: 'Working' };
  return own ? { detail: detail + ' · Idle', shortDetail: 'Idle' } : { detail, shortDetail: 'Start conversation' };
}

function otherDetail(entry: SharedProject, session: BotSessionSummary, offline: boolean) {
  const mine = session.membershipId === entry.project.membershipId;
  const waiting = !offline && mine && session.waiting;
  const warning = offline ? 'Offline' : waiting ? (stateWord(session.waitingReason) ?? 'Needs you') : undefined;
  const shortDetail = mine ? 'Consult' : `${personName(entry, session.membershipId)}, read only`;
  return { waiting, warning, shortDetail, detail: sessionDetail(entry, session) };
}

/** One shared bot: your own conversation with it, then the ones others started. */
export function SharedBotRows({ entry, bot, worker }: BotRow) {
  const { sessions, offline } = useSharedSessions(entry, bot);
  const warning = offline ? 'Offline' : undefined;
  const mine = entry.project.membershipId;
  const others = (sessions ?? []).filter((s) => s.kind !== 'direct' || s.membershipId !== mine);
  const base = `shared-bot-${entry.project.id}-${bot.id}`;
  const row = { title: bot.name, worker, context: entry.project.name };
  const own = sessions?.find((s) => s.kind === 'direct' && s.membershipId === mine);
  const waiting = !offline && !!own?.waiting;
  const running = !offline && !waiting && !!own?.running;
  return (
    <>
      <ListRow
        {...row}
        testID={base}
        waiting={waiting}
        running={running}
        warning={waiting ? (stateWord(own?.waitingReason) ?? 'Needs you') : warning}
        {...ownDetail(!!sessions, own, offline)}
        onPress={() => openSharedBot(entry, bot)}
      />
      {others.map((session) => (
        <Fragment key={session.id}>
          <Divider />
          <ListRow
            {...row}
            testID={`${base}-session-${session.id}`}
            {...otherDetail(entry, session, offline)}
            onPress={() => openSharedBot(entry, bot, session.id)}
          />
        </Fragment>
      ))}
    </>
  );
}

/** What a removed bot left to read, under a line of its own. Nothing for a bot nobody talked to. */
export function RemovedBotRows({ entry, bot, worker }: BotRow) {
  const { sessions = [], offline } = useSharedSessions(entry, bot);
  return sessions.map((session) => (
    <Fragment key={session.id}>
      <Divider />
      <ListRow
        title={bot.name}
        worker={worker}
        context={entry.project.name}
        testID={`removed-bot-${bot.id}-session-${session.id}`}
        warning={offline ? 'Offline' : undefined}
        detail={`Removed · ${sessionDetail(entry, session)}`}
        onPress={() => openSharedBot(entry, bot, session.id)}
      />
    </Fragment>
  ));
}
