import { FadingName } from '../ui/fading-name';
import { Children, Fragment, useEffect, useState, useCallback, type ReactNode } from 'react';
import { Alert, Pressable } from 'react-native';
import type { SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import { useSharedSessions } from '../../hooks/useSharedBots';
import { openScreen } from '../../lib/open-screen';
import { switchServer } from '../../lib/switch-server';
import { assertWorker } from '../../lib/worker-projects';
import type { SharedProject } from '../../lib/shared-bots/directory';
import { projectWorker, type ProjectGroup } from '../../lib/project-groups';
import { useServersStore } from '../../store/servers';
import { newSessionAdapterId } from '../../store/adapters';
import { DRAFT_CHAT_ID, useDraftSessionStore } from '../../store/draft-session';
import { Divider, Group, GroupRow } from '../ui/group';
import { Text } from '../ui/text';
import { ConversationRow } from './ProjectGroupList';
import { stateWord } from '../../lib/session-list';
import { openSharedBot } from './SharedBotRows';
import { ListRow } from './ListRow';
import { OfferRow } from './OfferRow';

type Target = ProjectGroup['targets'][number];
async function start({ worker, projectId }: Target) {
  try {
    const { server, origin } = worker;
    assertWorker(server, origin);
    if (useServersStore.getState().activeId !== server.id) await switchServer(server.id);
    assertWorker(server, origin);
    if (useServersStore.getState().activeId !== server.id) return;
    useDraftSessionStore.getState().init(projectId, newSessionAdapterId());
    openScreen('/chat/' + DRAFT_CHAT_ID);
  } catch {
    Alert.alert('Could not open this project', 'Check the worker connection and try again.');
  }
}

export function ProjectStart({ group }: { group: ProjectGroup }) {
  const targets = group.targets.filter((t) => t.worker.state === 'connected');
  if (!targets.length) return null;
  return (
    <Group>
      {targets.map((target, i) => (
        <GroupRow
          key={target.worker.server.id}
          last={i === targets.length - 1}
          label={targets.length === 1 ? 'New session' : 'New session on ' + target.worker.server.label}
          onPress={() => void start(target)}
        />
      ))}
    </Group>
  );
}

type Shared = { entry: SharedProject; bot: SharedBot; worker?: string };
type Active = Shared & { waiting: boolean; reason?: string };
type Report = (key: string, active?: Active) => void;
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

function sharedRow({ entry, bot, worker, waiting, reason }: Active, summary = false) {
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
      testID={'active-' + bot.id}
      onPress={() => openSharedBot(entry, bot)}
    />
  );
}

function Divided({ children }: { children: ReactNode }) {
  return Children.toArray(children).map((row, index) => (
    <Fragment key={index}>
      {index > 0 && <Divider />}
      {row}
    </Fragment>
  ));
}

function useActiveBots() {
  const [active, setActive] = useState<Record<string, Active>>({});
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
          <Divided>
            <ProjectLink group={g} select={select} />
            {g.rows
              .filter(
                (r) =>
                  r.worker.state === 'connected' &&
                  (r.conversation.status === 'needs-you' || r.conversation.status === 'running'),
              )
              .map((row) => (
                <ConversationRow key={row.worker.server.id + row.conversation.chatId} row={row} group={g} />
              ))}
            {g.shared.flatMap((entry) =>
              entry.offers.map((offer) => <OfferRow key={offer.id} entry={entry} offer={offer} />),
            )}
            {shared.filter((b) => g.shared.includes(b.entry)).map((b) => sharedRow(b))}
          </Divided>
        </Group>
      ))}
    </>
  );
}

function ProjectLink({ group, select }: { group: ProjectGroup; select: (key: string) => void }) {
  const offline =
    group.targets.some((t) => t.worker.state === 'offline') || group.rows.some((r) => r.worker.state === 'offline');
  const note = [group.shared.length > 0 && 'Shared', offline && 'Offline'].filter(Boolean).join(' · ');
  return (
    <Pressable
      accessibilityRole="button"
      className="min-h-11 flex-row items-center gap-3 px-4"
      onPress={() => select(group.key)}
    >
      <FadingName fill className="text-mv-16 font-semibold text-mv-text">
        {group.name}
      </FadingName>
      {note !== '' && <Text className="text-mv-13 text-mv-text-3">{note}</Text>}
    </Pressable>
  );
}

function Waiting({ groups, shared }: { groups: ProjectGroup[]; shared: Active[] }) {
  const waiting = groups.flatMap((g) =>
    g.rows
      .filter((r) => r.worker.state === 'connected' && r.conversation.status === 'needs-you')
      .map((row) => (
        <ConversationRow key={row.worker.server.id + row.conversation.chatId} row={row} group={g} summary />
      )),
  );
  const offers = groups.flatMap((g) =>
    g.shared.flatMap((entry) =>
      entry.offers.map((offer) => <OfferRow summary key={offer.id} entry={entry} offer={offer} />),
    ),
  );
  const bots = shared.filter((b) => b.waiting);
  if (!waiting.length && !bots.length && !offers.length) return null;
  return (
    <Group header="Needs you">
      <Divided>
        {waiting}
        {offers}
        {bots.map((b) => sharedRow(b, true))}
      </Divided>
    </Group>
  );
}
