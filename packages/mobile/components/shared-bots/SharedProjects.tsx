import { Fragment } from 'react';
import { Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { ChevronRight, Users } from 'lucide-react-native';
import { useUniwind } from 'uniwind';
import type { SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import { useSharedDirectoryPolling, useSharedSessions } from '../../hooks/useSharedBots';
import { refreshSharedDirectory, personName, type SharedProject } from '../../lib/shared-bots/directory';
import type { BotSessionSummary } from '@qlan-ro/mainframe-client-core/api/shared-bot-types';
import { Divider, Group } from '../ui/group';
import { Text } from '../ui/text';
import { MV_DARK, MV_LIGHT } from '../../theme/tokens';

type RowProps = { testID: string; title: string; detail: string; onPress: () => void };

function Row({ testID, title, detail, onPress }: RowProps) {
  const t = useUniwind().theme === 'dark' ? MV_DARK : MV_LIGHT;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${detail}`}
      onPress={onPress}
      className="min-h-11 flex-row items-center gap-3 px-4 py-3"
    >
      <Users size={18} color={t.text3} />
      <View className="min-w-0 flex-1">
        <Text numberOfLines={2} className="text-mv-16 font-semibold text-mv-text">
          {title}
        </Text>
        <Text numberOfLines={2} className="mt-0.5 text-mv-13 text-mv-text-2">
          {detail}
        </Text>
      </View>
      <ChevronRight size={15} color={t.text4} />
    </Pressable>
  );
}

function open(entry: SharedProject, bot: SharedBot, sessionId?: string) {
  const { id: projectId, membershipId } = entry.project;
  router.push({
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

function BotRows({ entry, bot }: { entry: SharedProject; bot: SharedBot }) {
  const sessions = useSharedSessions(entry, bot);
  const mine = entry.project.membershipId;
  const own = sessions.some((s) => s.kind === 'direct' && s.membershipId === mine);
  const others = sessions.filter((s) => s.kind !== 'direct' || s.membershipId !== mine);
  const base = `shared-bot-${entry.project.id}-${bot.id}`;
  return (
    <>
      <Row
        testID={base}
        title={bot.name}
        detail={own ? 'Shared bot · Your conversation' : 'Shared bot · Start your conversation'}
        onPress={() => open(entry, bot)}
      />
      {others.map((session) => (
        <Fragment key={session.id}>
          <Divider />
          <Row
            testID={`${base}-session-${session.id}`}
            title={bot.name}
            detail={sessionDetail(entry, session)}
            onPress={() => open(entry, bot, session.id)}
          />
        </Fragment>
      ))}
    </>
  );
}

function ProjectGroup({ entry }: { entry: SharedProject }) {
  return (
    <Group header={`${entry.project.name} · Shared`} testID={`shared-project-${entry.project.id}`}>
      {entry.bots.length === 0 && (
        <Text className="min-h-11 px-4 py-3 text-mv-15 text-mv-text-2">No shared bots in this project yet.</Text>
      )}
      {entry.bots.map((bot, index) => (
        <Fragment key={bot.id}>
          {index > 0 && <Divider />}
          <BotRows entry={entry} bot={bot} />
        </Fragment>
      ))}
    </Group>
  );
}

export function SharedProjects() {
  const { account, status, projects } = useSharedDirectoryPolling();
  if (!account) return null;
  return (
    <>
      {status === 'loading' && <Text className="px-5 pb-4 text-mv-15 text-mv-text-2">Loading shared projects…</Text>}
      {status === 'failed' && (
        <Pressable
          testID="shared-retry"
          accessibilityRole="button"
          onPress={() => void refreshSharedDirectory()}
          className="min-h-11 px-5 pb-4"
        >
          <Text className="text-mv-15 text-mv-text">Shared projects couldn’t load. Tap to retry.</Text>
        </Pressable>
      )}
      {status === 'ready' && projects.length === 0 && (
        <Text className="px-5 pb-4 text-mv-15 text-mv-text-2">You aren’t a member of any Cloud project yet.</Text>
      )}
      {projects.map((entry) => (
        <ProjectGroup key={JSON.stringify([entry.project.id, entry.project.membershipId])} entry={entry} />
      ))}
    </>
  );
}
