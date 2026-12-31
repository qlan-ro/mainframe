import { Fragment, useState } from 'react';
import { Pressable } from 'react-native';
import { coordinatorRole } from '@qlan-ro/mainframe-client-core/sessions/view-model/placed-name';
import { formatRelativeTime } from '@qlan-ro/mainframe-client-core/sessions/view-model/relative-time';
import { stateWord } from '../../lib/session-list';
import { openScreen } from '../../lib/open-screen';
import { useNow } from '../../hooks/useNow';
import type { WorkerState } from '../../hooks/useWorkers';
import { placedTitle, projectWorker, type ProjectGroup, type ProjectRow } from '../../lib/project-groups';
import { Divider, Group } from '../ui/group';
import { Text } from '../ui/text';
import { ListRow } from './ListRow';
import { OfferRow } from './OfferRow';
import { RemovedBotRows, SharedBotRows } from './SharedBotRows';

const MINUTE = 60_000;
const VISIBLE_SESSIONS = 5;
const BLOCKED: Partial<Record<WorkerState, string>> = {
  offline: 'Offline',
  'needs-repair': 'Pair again',
  disconnected: 'Disconnected',
};

function warningOf({ worker, conversation }: ProjectRow) {
  if (worker.state === 'connected' && conversation.status === 'needs-you')
    return stateWord(conversation.waitingReason) ?? 'Needs you';
  return BLOCKED[worker.state];
}

function detailOf({ worker, conversation }: ProjectRow, now: number) {
  const working = worker.state === 'connected' && conversation.status === 'running' && 'Working';
  if (conversation.kind !== 'session') {
    const idle = worker.state === 'connected' && conversation.status === 'idle' && 'Idle';
    const role = conversation.kind === 'coordinator' && coordinatorRole(conversation.title);
    return [role, working || idle, conversation.shared && 'Shared'].filter(Boolean).join(' · ');
  }
  return working || (warningOf({ worker, conversation }) ? '' : formatRelativeTime(conversation.updatedAt, now));
}

interface ConversationRowProps {
  row: ProjectRow;
  group: ProjectGroup;
  /** Among what waits for the person in every project, so it names its own. */
  summary?: boolean;
  level?: 'project' | 'under';
}

function rowDetail(row: ProjectRow, { group, summary, level }: Omit<ConversationRowProps, 'row'>, now: number) {
  const { kind, title } = row.conversation;
  if (summary) return kind === 'coordinator' ? coordinatorRole(title) : kind === 'bot' ? 'Bot' : group.name;
  const detail = detailOf(row, now);
  return level === 'project' && detail === 'Idle' ? '' : detail;
}

export function ConversationRow({ row, group, summary, level }: ConversationRowProps) {
  const now = useNow(MINUTE);
  const { worker, conversation } = row;
  const { chatId } = conversation;
  const title = summary ? placedTitle(conversation, group.name) : conversation.title;
  const params = { workerId: worker.server.id, origin: worker.origin, chatId, project: group.name };
  return (
    <ListRow
      testID={`${summary ? 'waiting' : 'conversation'}-${worker.server.id}-${chatId}`}
      title={title}
      worker={projectWorker(group, row)}
      waiting={worker.state === 'connected' && conversation.status === 'needs-you'}
      running={worker.state === 'connected' && conversation.status === 'running'}
      context={title === conversation.title ? group.name : undefined}
      level={level}
      detail={rowDetail(row, { group, summary, level }, now)}
      warning={summary ? stateWord(conversation.waitingReason) : warningOf(row)}
      onPress={() => openScreen({ pathname: '/conversation', params })}
    />
  );
}

/** What waits for an answer first, then bots, then sessions. */
function groupItems(group: ProjectGroup, rows: ProjectRow[]) {
  const { shared } = group;
  const conversationItem = (row: ProjectRow) => ({
    id: `${row.worker.server.id}-${row.conversation.chatId}`,
    node: <ConversationRow row={row} group={group} />,
  });
  return [
    ...shared.flatMap((entry) =>
      entry.offers.map((offer) => ({ id: `offer-${offer.id}`, node: <OfferRow entry={entry} offer={offer} /> })),
    ),
    ...rows.filter(({ conversation }) => conversation.kind !== 'session').map(conversationItem),
    ...shared.flatMap((entry) =>
      entry.bots.map((bot) => ({
        id: `shared-${bot.id}`,
        node: <SharedBotRows entry={entry} bot={bot} worker={projectWorker(group, bot)} />,
      })),
    ),
    ...rows.filter(({ conversation }) => conversation.kind === 'session').map(conversationItem),
  ];
}

function emptyText({ shared, hasOlder }: ProjectGroup) {
  if (hasOlder) return 'No recent sessions. Any older ones are in Sessions.';
  return shared.length ? 'No shared bots in this project yet.' : 'No sessions yet.';
}

/** One project's bots, shared bots and latest sessions, from whichever workers have them. */
export function ProjectGroupList({ group }: { group: ProjectGroup }) {
  const [expanded, setExpanded] = useState(false);
  const { key, name, rows, shared } = group;
  const bots = rows.filter(({ conversation }) => conversation.kind !== 'session');
  const sessions = rows.slice(bots.length);
  const visible = expanded ? sessions : sessions.slice(0, VISIBLE_SESSIONS);
  const hidden = sessions.length - visible.length;
  const items = groupItems(group, [...bots, ...visible]);
  return (
    <Group testID={`project-group-${key}`}>
      {items.length === 0 && <Text className="min-h-11 px-4 py-3 text-mv-15 text-mv-text-2">{emptyText(group)}</Text>}
      {items.map(({ id, node }, index) => (
        <Fragment key={id}>
          {index > 0 && <Divider />}
          {node}
        </Fragment>
      ))}
      {shared.flatMap((entry) =>
        entry.removed.map((bot) => (
          <RemovedBotRows key={bot.id} entry={entry} bot={bot} worker={projectWorker(group, bot)} />
        )),
      )}
      {hidden > 0 && (
        <>
          <Divider />
          <Pressable
            testID={`project-group-${key}-more`}
            accessibilityRole="button"
            accessibilityLabel={`Show ${hidden} more in ${name}`}
            onPress={() => setExpanded(true)}
            className="min-h-11 justify-center px-4"
          >
            <Text className="text-mv-15 text-mv-accent">Show {hidden} more</Text>
          </Pressable>
        </>
      )}
    </Group>
  );
}
