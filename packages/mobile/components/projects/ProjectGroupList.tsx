import { Fragment, useState } from 'react';
import { Pressable } from 'react-native';
import { formatRelativeTime } from '@qlan-ro/mainframe-client-core/sessions/view-model/relative-time';
import { openScreen } from '../../lib/open-screen';
import { useNow } from '../../hooks/useNow';
import type { WorkerState } from '../../hooks/useWorkers';
import type { ProjectGroup, ProjectRow } from '../../lib/project-groups';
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
  if (worker.state === 'connected' && conversation.status === 'needs-you') return 'Needs you';
  return BLOCKED[worker.state];
}

function detailOf({ worker, conversation }: ProjectRow, showWorker: boolean, now: number) {
  const place = showWorker && worker.server.label;
  const working = worker.state === 'connected' && conversation.status === 'running' && 'Working';
  if (conversation.kind !== 'session')
    return [working, place, conversation.shared && 'Shared'].filter(Boolean).join(' · ');
  return [place, working || (!warningOf({ worker, conversation }) && formatRelativeTime(conversation.updatedAt, now))]
    .filter(Boolean)
    .join(' · ');
}

export function ConversationRow({
  row,
  group,
  showWorker,
  summary,
}: {
  summary?: boolean;
  row: ProjectRow;
  group: string;
  showWorker: boolean;
}) {
  const now = useNow(MINUTE);
  const { worker, conversation } = row;
  const { chatId, title } = conversation;
  const params = { workerId: worker.server.id, origin: worker.origin, chatId, project: group };
  return (
    <ListRow
      testID={`${summary ? 'waiting' : 'conversation'}-${worker.server.id}-${chatId}`}
      title={title}
      waiting={warningOf(row) === 'Needs you'}
      running={worker.state === 'connected' && conversation.status === 'running'}
      context={group}
      detail={summary ? group : detailOf(row, showWorker, now)}
      warning={summary ? undefined : warningOf(row)}
      onPress={() => openScreen({ pathname: '/conversation', params })}
    />
  );
}

/** What waits for an answer first, then bots, then sessions. */
function groupItems({ name, shared }: ProjectGroup, rows: ProjectRow[], showWorker: boolean) {
  const conversationItem = (row: ProjectRow) => ({
    id: `${row.worker.server.id}-${row.conversation.chatId}`,
    node: (
      <ConversationRow
        row={row}
        group={name}
        showWorker={showWorker && rows.some((r) => r !== row && r.conversation.title === row.conversation.title)}
      />
    ),
  });
  return [
    ...shared.flatMap((entry) =>
      entry.offers.map((offer) => ({ id: `offer-${offer.id}`, node: <OfferRow entry={entry} offer={offer} /> })),
    ),
    ...rows.filter(({ conversation }) => conversation.kind !== 'session').map(conversationItem),
    ...shared.flatMap((entry) =>
      entry.bots.map((bot) => ({ id: `shared-${bot.id}`, node: <SharedBotRows entry={entry} bot={bot} /> })),
    ),
    ...rows.filter(({ conversation }) => conversation.kind === 'session').map(conversationItem),
  ];
}

function emptyText({ shared, hasOlder }: ProjectGroup) {
  if (hasOlder) return 'No recent conversations. Any older ones are in Sessions.';
  return shared.length ? 'No shared bots in this project yet.' : 'No conversations yet.';
}

/** One project's bots, shared bots and latest sessions, from whichever workers have them. */
export function ProjectGroupList({ group, showWorker }: { group: ProjectGroup; showWorker: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const { key, name, rows, shared } = group;
  const bots = rows.filter(({ conversation }) => conversation.kind !== 'session');
  const sessions = rows.slice(bots.length);
  const visible = expanded ? sessions : sessions.slice(0, VISIBLE_SESSIONS);
  const hidden = sessions.length - visible.length;
  const items = groupItems(group, [...bots, ...visible], showWorker);
  return (
    <Group header={shared.length ? 'Shared' : undefined} testID={`project-group-${key}`}>
      {items.length === 0 && <Text className="min-h-11 px-4 py-3 text-mv-15 text-mv-text-2">{emptyText(group)}</Text>}
      {items.map(({ id, node }, index) => (
        <Fragment key={id}>
          {index > 0 && <Divider />}
          {node}
        </Fragment>
      ))}
      {shared.flatMap((entry) => entry.removed.map((bot) => <RemovedBotRows key={bot.id} entry={entry} bot={bot} />))}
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
