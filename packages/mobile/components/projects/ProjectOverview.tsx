import { FadingName } from '../ui/fading-name';
import { Children, Fragment, useEffect, useState, useCallback, type ReactNode } from 'react';
import { Pressable } from 'react-native';
import type { SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import { PERSONAL, projectWorker, type ProjectGroup, type ProjectRow } from '../../lib/project-groups';
import { useSharedSessions } from '../../hooks/useSharedBots';
import type { SharedProject } from '../../lib/shared-bots/directory';
import { Divider, Group } from '../ui/group';
import { Text } from '../ui/text';
import { ConversationRow } from './ProjectGroupList';
import { stateWord } from '../../lib/session-list';
import { openSharedBot } from './SharedBotRows';
import { ListRow } from './ListRow';
import { OfferRow } from './OfferRow';

type Shared = { entry: SharedProject; bot: SharedBot; worker?: string };
type ActiveBot = Shared & { waiting: boolean; reason?: string };
type Report = (key: string, active?: ActiveBot) => void;
function Follow({ entry, bot, worker, report }: Shared & { report: Report }) {
  const { sessions, offline } = useSharedSessions(entry, bot);
  const own = sessions?.find((s) => s.kind === 'direct' && s.membershipId === entry.project.membershipId);
  const waiting = !!own?.waiting;
  const running = !!own?.running;
  const reason = stateWord(own?.waitingReason);
  useEffect(() => {
    const key = entry.project.id + ':' + bot.id;
    if (!offline && (waiting || running)) report(key, { entry, bot, worker, waiting, reason });
    return () => report(key);
  }, [entry, bot, worker, report, offline, waiting, running, reason]);
  return null;
}

function sharedRow({ entry, bot, worker, waiting, reason }: ActiveBot, summary = false) {
  return (
    <ListRow
      key={bot.id}
      context={entry.project.name}
      title={bot.name}
      worker={worker}
      detail={summary ? entry.project.name : waiting ? '' : 'Working'}
      waiting={waiting}
      warning={waiting ? (reason ?? (summary ? undefined : 'Needs you')) : undefined}
      running={!waiting}
      level={summary ? undefined : 'under'}
      testID={'active-' + bot.id}
      onPress={() => openSharedBot(entry, bot)}
    />
  );
}

function Divided({ inset, children }: { inset?: number; children: ReactNode }) {
  return Children.toArray(children).map((row, index) => (
    <Fragment key={index}>
      {index > 0 && <Divider inset={inset} />}
      {row}
    </Fragment>
  ));
}

function useActiveBots() {
  const [active, setActive] = useState<Record<string, ActiveBot>>({});
  const report = useCallback<Report>(
    (key, value) =>
      setActive((previous) => {
        const next = { ...previous };
        if (value) next[key] = value;
        else delete next[key];
        return next;
      }),
    [],
  );
  return { shared: Object.values(active), report };
}

export function ProjectOverview({ groups, select }: { groups: ProjectGroup[]; select: (key: string) => void }) {
  const { shared, report } = useActiveBots();
  return (
    <>
      {groups.flatMap((g) =>
        g.shared.flatMap((entry) =>
          entry.bots.map((bot) => (
            <Follow
              key={entry.project.id + bot.id}
              entry={entry}
              bot={bot}
              worker={projectWorker(g, bot)}
              report={report}
            />
          )),
        ),
      )}
      <Waiting groups={groups} shared={shared} />
      {groups.map((g) => (
        <Group key={g.key} testID={'project-summary-' + g.key}>
          {g.key === PERSONAL ? (
            <Divided>{conversationRows(g, g.rows, { level: 'project' })}</Divided>
          ) : (
            <Active group={g} shared={shared.filter((b) => g.shared.includes(b.entry))} select={select} />
          )}
        </Group>
      ))}
    </>
  );
}

function conversationRows(
  group: ProjectGroup,
  rows: ProjectRow[],
  look: { summary?: boolean; level?: 'project' | 'under' },
) {
  return rows.map((row) => (
    <ConversationRow key={row.worker.server.id + row.conversation.chatId} row={row} group={group} {...look} />
  ));
}

const isSession = ({ conversation }: ProjectRow) => conversation.kind === 'session';
const asks = ({ worker, conversation }: ProjectRow) =>
  worker.state === 'connected' && conversation.status === 'needs-you';
const works = ({ worker, conversation }: ProjectRow) =>
  worker.state === 'connected' && conversation.status === 'running';

/** A project and only what waits or works in it: handoffs, bots, then sessions. */
function Active({
  group,
  shared,
  select,
}: {
  group: ProjectGroup;
  shared: ActiveBot[];
  select: (key: string) => void;
}) {
  const active = group.rows.filter((row) => asks(row) || works(row));
  const rowsOf = (session: boolean) =>
    conversationRows(
      group,
      active.filter((row) => isSession(row) === session),
      { level: 'under' },
    );
  return (
    <Divided inset={32}>
      <ProjectLink group={group} select={select} />
      {group.shared.flatMap((entry) =>
        entry.offers.map((offer) => <OfferRow key={offer.id} entry={entry} offer={offer} level="under" />),
      )}
      {rowsOf(false)}
      {shared.map((bot) => sharedRow(bot))}
      {rowsOf(true)}
    </Divided>
  );
}

function offlineNote({ targets, rows }: ProjectGroup) {
  const offline = [...targets, ...rows].filter(({ worker }) => worker.state === 'offline');
  const names = [...new Set(offline.map(({ worker }) => worker.server.label))];
  if (names.length > 1) return `${names.length} workers are offline`;
  return names[0] && `${names[0]} is offline`;
}

function ProjectLink({ group, select }: { group: ProjectGroup; select: (key: string) => void }) {
  const note = [group.shared.length > 0 && 'Shared', offlineNote(group)].filter(Boolean).join(' · ');
  return (
    <Pressable
      accessibilityRole="button"
      className="min-h-11 flex-row items-center gap-3 px-4"
      onPress={() => select(group.key)}
    >
      <FadingName fill className="text-mv-16 font-semibold text-mv-text">
        {group.name}
      </FadingName>
      {note !== '' && (
        <Text numberOfLines={1} className="max-w-[60%] text-mv-13 text-mv-text-3">
          {note}
        </Text>
      )}
    </Pressable>
  );
}

function Waiting({ groups, shared }: { groups: ProjectGroup[]; shared: ActiveBot[] }) {
  const rowsOf = (session: boolean) =>
    groups.flatMap((g) =>
      conversationRows(
        g,
        g.rows.filter((row) => asks(row) && isSession(row) === session),
        { summary: true },
      ),
    );
  const [ownBots, sessions] = [rowsOf(false), rowsOf(true)];
  const offers = groups.flatMap((g) =>
    g.shared.flatMap((entry) =>
      entry.offers.map((offer) => <OfferRow summary key={offer.id} entry={entry} offer={offer} />),
    ),
  );
  const bots = shared.filter((b) => b.waiting);
  if (!ownBots.length && !sessions.length && !bots.length && !offers.length) return null;
  return (
    <Group header="Needs you">
      <Divided>
        {offers}
        {ownBots}
        {bots.map((b) => sharedRow(b, true))}
        {sessions}
      </Divided>
    </Group>
  );
}
