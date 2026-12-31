import { Children, Fragment, useEffect, useState, useCallback, type ReactNode } from 'react';
import { Pressable } from 'react-native';
import type { SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import { PERSONAL, placedGroups, projectWorker, type ProjectGroup, type ProjectRow } from '../../lib/project-groups';
import { useSharedSessions } from '../../hooks/useSharedBots';
import type { SharedProject } from '../../lib/shared-bots/directory';
import { Divider, Group } from '../ui/group';
import { Text } from '../ui/text';
import { ConversationRow } from './ProjectGroupList';
import { placedName } from '@qlan-ro/mainframe-client-core/sessions/view-model/placed-name';
import { stateWord } from '../../lib/session-list';
import { openSharedBot } from './SharedBotRows';
import { ListRow } from './ListRow';
import { OfferRow } from './OfferRow';
import { ProjectLink } from './ProjectLink';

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
      context={summary ? undefined : entry.project.name}
      title={summary ? placedName(bot.name, entry.project.name) : bot.name}
      worker={worker}
      detail={summary ? 'Shared bot' : waiting ? '' : 'Working'}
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
  const { listed, hidden } = placedGroups(groups);
  const summary = (g: ProjectGroup) => <ProjectSummary key={g.key} {...{ shared, select }} group={g} />;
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
      <Waiting groups={listed} shared={shared} />
      {listed.map(summary)}
      {hidden.length > 0 && (
        <Hidden count={hidden.length} waiting={sum(hidden.map((g) => waitingIn(g, shared)))}>
          {hidden.map(summary)}
        </Hidden>
      )}
    </>
  );
}

type SummaryProps = { group: ProjectGroup; shared: ActiveBot[]; select: (key: string) => void };

const botsOf = (group: ProjectGroup, shared: ActiveBot[]) => shared.filter((b) => group.shared.includes(b.entry));

function ProjectSummary({ group, shared, select }: SummaryProps) {
  return (
    <Group testID={'project-summary-' + group.key}>
      {group.key === PERSONAL ? (
        <Divided>{conversationRows(group, group.rows, { level: 'project' })}</Divided>
      ) : (
        <Active group={group} shared={botsOf(group, shared)} select={select} />
      )}
    </Group>
  );
}

const sum = (counts: number[]) => counts.reduce((total, count) => total + count, 0);

function waitingIn(group: ProjectGroup, shared: ActiveBot[]) {
  const offers = sum(group.shared.map((entry) => entry.offers.length));
  return offers + group.rows.filter(asks).length + botsOf(group, shared).filter((bot) => bot.waiting).length;
}

/** What was hidden stays one tap away, and says when it needs the person. */
function Hidden({ count, waiting, children }: { count: number; waiting: number; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const label = `${open ? 'Put away' : 'Show'} ${count} ${count === 1 ? 'project' : 'projects'}`;
  const needs = waiting > 0 && `${waiting} ${waiting === 1 ? 'needs' : 'need'} you`;
  return (
    <>
      <Group header="Hidden on your Mac" testID="projects-hidden">
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          accessibilityLabel={[label, needs].filter(Boolean).join(', ')}
          className="min-h-11 flex-row items-center justify-between gap-3 px-4"
          onPress={() => setOpen(!open)}
        >
          <Text className="text-mv-16 text-mv-accent-ink">{label}</Text>
          {needs && <Text className="text-mv-15 font-semibold text-mv-amber">{needs}</Text>}
        </Pressable>
      </Group>
      {open && children}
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
function Active({ group, shared, select }: SummaryProps) {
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
