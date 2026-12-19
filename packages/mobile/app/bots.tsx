import { Fragment } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { ChevronRight, MessageSquare, Server } from 'lucide-react-native';
import { useUniwind } from 'uniwind';
import { CloudAccount } from '../components/shared-bots/CloudSignIn';
import { SharedProjects } from '../components/shared-bots/SharedProjects';
import { NavBar } from '../components/ui/nav-bar';
import { Divider, Group } from '../components/ui/group';
import { Text } from '../components/ui/text';
import { useBotList, type BotWorker } from '../hooks/useBotWorkers';
import type { BotProject, Conversation } from '../lib/project-bots';
import { MV_DARK, MV_LIGHT } from '../theme/tokens';

const STATE_COPY = { loading: 'Checking…', reachable: 'Available', offline: 'Offline', 'needs-repair': 'Pair again' };

function open(worker: BotWorker, project: BotProject, bot: Conversation) {
  router.push({
    pathname: '/bot',
    params: {
      workerId: worker.server.id,
      origin: worker.origin,
      projectId: project.id,
      botId: bot.botId,
      chatId: bot.chatId,
    },
  });
}

interface RowProps {
  worker: BotWorker;
  thread?: { project: BotProject; bot: Conversation };
}

function Row({ worker, thread }: RowProps) {
  const { server, state } = worker;
  const t = useUniwind().theme === 'dark' ? MV_DARK : MV_LIGHT;
  const Icon = thread ? MessageSquare : Server;
  const title = thread ? thread.bot.title : server.label;
  const status = STATE_COPY[state];
  const detail = thread ? [server.label, thread.bot.shared && 'Shared', status].filter(Boolean).join(' · ') : status;
  const layout = 'min-h-11 flex-row items-center gap-3 px-4 py-3';
  const content = (
    <>
      <Icon size={18} color={t.text3} />
      <View className="min-w-0 flex-1">
        <Text numberOfLines={2} className="text-mv-16 font-semibold text-mv-text">
          {title}
        </Text>
        <Text numberOfLines={2} className="mt-0.5 text-mv-13 text-mv-text-2">
          {detail}
        </Text>
      </View>
    </>
  );
  if (!thread)
    return (
      <View testID={`bot-worker-${server.id}`} className={layout}>
        {content}
      </View>
    );
  return (
    <Pressable
      testID={`bot-thread-${server.id}-${thread.project.id}-${thread.bot.botId}`}
      accessibilityRole="button"
      accessibilityLabel={[thread.project.name, title, detail].join(', ')}
      onPress={() => open(worker, thread.project, thread.bot)}
      className={layout}
    >
      {content}
      <ChevronRight size={15} color={t.text4} />
    </Pressable>
  );
}

function ProjectGroup({ worker, project }: { worker: BotWorker; project: BotProject }) {
  return (
    <Group header={project.name} testID={`bot-project-${worker.server.id}-${project.id}`}>
      {project.conversations.map((bot, index) => (
        <Fragment key={bot.botId}>
          {index > 0 && <Divider />}
          <Row worker={worker} thread={{ project, bot }} />
        </Fragment>
      ))}
    </Group>
  );
}

export default function BotListScreen() {
  const { workers, loading, incomplete, refresh } = useBotList();
  const empty = workers.every((worker) => worker.projects.length === 0);
  return (
    <View className="flex-1 bg-mv-window-bg">
      <NavBar back title="Bots" testID="bots-nav" onBackPress={() => router.back()} />
      <ScrollView
        contentContainerStyle={{ paddingTop: 16, paddingBottom: 44 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={refresh} />}
      >
        {incomplete && (
          <Pressable testID="bots-retry" accessibilityRole="button" onPress={refresh} className="min-h-11 px-5 pb-4">
            <Text className="text-mv-15 text-mv-text">Some conversations couldn’t load. Tap to retry.</Text>
          </Pressable>
        )}
        {!loading && !incomplete && empty && (
          <Text className="px-5 pb-4 text-mv-15 text-mv-text-2">
            {workers.length
              ? 'No bot conversations from paired workers.'
              : 'Pair a worker to see its bot conversations.'}
          </Text>
        )}
        {workers.map((worker) =>
          worker.projects.map((project) => (
            <ProjectGroup key={JSON.stringify([worker.origin, project.id])} worker={worker} project={project} />
          )),
        )}
        <SharedProjects />
        <Group header="Workers" testID="bot-workers">
          {workers.map((worker, index) => (
            <Fragment key={worker.origin}>
              {index > 0 && <Divider />}
              <Row worker={worker} />
            </Fragment>
          ))}
        </Group>
        <CloudAccount />
      </ScrollView>
    </View>
  );
}
