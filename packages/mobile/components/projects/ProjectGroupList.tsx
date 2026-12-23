import { Fragment, useState } from 'react';
import { Pressable } from 'react-native';
import { router } from 'expo-router';
import { Bot, MessageSquare } from 'lucide-react-native';
import { formatRelativeTime } from '@qlan-ro/mainframe-client-core/sessions/view-model/relative-time';
import { useNow } from '../../hooks/useNow';
import type { WorkerState } from '../../hooks/useWorkers';
import type { ProjectGroup, ProjectRow } from '../../lib/project-groups';
import { Divider, Group } from '../ui/group';
import { Text } from '../ui/text';
import { ListRow } from './ListRow';
import { SharedBotRows } from './SharedBotRows';

const MINUTE = 60_000;
const VISIBLE_SESSIONS = 5;
const BLOCKED: Partial<Record<WorkerState, string>> = {
  offline: 'Offline',
  'needs-repair': 'Pair again',
  disconnected: 'Disconnected',
};

const SESSION_STATUS = { 'needs-you': 'Needs you', running: 'Working', idle: '' };

function detailOf({ worker, conversation }: ProjectRow, showWorker: boolean, now: number) {
  const place = showWorker && worker.server.label;
  if (conversation.kind !== 'session') return [place, conversation.shared && 'Shared'].filter(Boolean).join(' · ');
  const live = worker.state === 'connected' && SESSION_STATUS[conversation.status];
  return [live, place, formatRelativeTime(conversation.updatedAt, now)].filter(Boolean).join(' · ');
}

function ConversationRow({ row, group, showWorker }: { row: ProjectRow; group: string; showWorker: boolean }) {
  const now = useNow(MINUTE);
  const { worker, conversation } = row;
  const { chatId, title, kind } = conversation;
  const params = { workerId: worker.server.id, origin: worker.origin, chatId, project: group };
  return (
    <ListRow
      testID={`conversation-${worker.server.id}-${chatId}`}
      icon={kind === 'session' ? MessageSquare : Bot}
      title={title}
      context={group}
      detail={detailOf(row, showWorker, now)}
      warning={BLOCKED[worker.state]}
      onPress={() => router.push({ pathname: '/conversation', params })}
    />
  );
}

/** One project's bots, shared bots and latest sessions, from whichever workers have them. */
export function ProjectGroupList({ group, showWorker }: { group: ProjectGroup; showWorker: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const { key, name, rows, shared } = group;
  const bots = rows.filter(({ conversation }) => conversation.kind !== 'session');
  const sessions = rows.slice(bots.length);
  const visible = expanded ? sessions : sessions.slice(0, VISIBLE_SESSIONS);
  const hidden = sessions.length - visible.length;
  const conversationItem = (row: ProjectRow) => ({
    id: `${row.worker.server.id}-${row.conversation.chatId}`,
    node: <ConversationRow row={row} group={name} showWorker={showWorker} />,
  });
  const items = [
    ...bots.map(conversationItem),
    ...shared.flatMap((entry) =>
      entry.bots.map((bot) => ({ id: `shared-${bot.id}`, node: <SharedBotRows entry={entry} bot={bot} /> })),
    ),
    ...visible.map(conversationItem),
  ];
  return (
    <Group header={shared.length ? `${name} · Shared` : name} testID={`project-group-${key}`}>
      {items.length === 0 && (
        <Text className="min-h-11 px-4 py-3 text-mv-15 text-mv-text-2">
          {shared.length ? 'No shared bots in this project yet.' : 'No conversations yet.'}
        </Text>
      )}
      {items.map(({ id, node }, index) => (
        <Fragment key={id}>
          {index > 0 && <Divider />}
          {node}
        </Fragment>
      ))}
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
