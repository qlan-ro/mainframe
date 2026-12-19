import { Fragment } from 'react';
import { Alert, Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { ChevronRight, MessageSquare, Server } from 'lucide-react-native';
import { useUniwind } from 'uniwind';
import { NavBar } from '../components/ui/nav-bar';
import { Divider, Group } from '../components/ui/group';
import { Text } from '../components/ui/text';
import { STATUS_COPY } from '../components/daemon/status';
import { useBotList, type BotWorker } from '../hooks/useBotWorkers';
import type { BotProject, Conversation } from '../lib/project-bots';
import { switchServer } from '../lib/switch-server';
import { useServersStore } from '../store/servers';
import { MV_DARK, MV_LIGHT } from '../theme/tokens';

function connect(worker: BotWorker) {
  const { id, label } = worker.server;
  void switchServer(id).catch(() => {
    const store = useServersStore.getState();
    if (store.activeId !== id) return;
    store.setStatus(id, 'unreachable');
    Alert.alert(`Could not connect to ${label}`, 'Check the worker and try again.');
  });
}

function open(worker: BotWorker, project: BotProject, bot: Conversation) {
  if (worker.state !== 'connected') connect(worker);
  router.push({
    pathname: '/bot',
    params: { workerId: worker.server.id, projectId: project.id, botId: bot.botId, chatId: bot.chatId },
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
  const status = state ? STATUS_COPY[state] : 'Disconnected';
  const detail = thread ? [server.label, thread.bot.shared && 'Shared', status].filter(Boolean).join(' · ') : status;
  const action = state === 'unreachable' ? 'Reconnect' : !state ? 'Connect' : null;
  const enabled = !!action || (!!thread && state === 'connected');
  const id = thread ? `bot-thread-${server.id}-${thread.project.id}-${thread.bot.botId}` : `bot-worker-${server.id}`;
  return (
    <Pressable
      testID={id}
      disabled={!enabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: !enabled }}
      accessibilityLabel={[thread?.project.name, title, detail, action].filter(Boolean).join(', ')}
      onPress={() => (thread ? open(worker, thread.project, thread.bot) : connect(worker))}
      className="min-h-11 flex-row items-center gap-3 px-4 py-3"
    >
      <Icon size={18} color={t.text3} />
      <View className="min-w-0 flex-1">
        <Text numberOfLines={2} className="text-mv-16 font-semibold text-mv-text">
          {title}
        </Text>
        <Text numberOfLines={2} className="mt-0.5 text-mv-13 text-mv-text-2">
          {detail}
        </Text>
      </View>
      {action ? (
        <Text className="text-mv-15 text-mv-accent">{action}</Text>
      ) : enabled ? (
        <ChevronRight size={15} color={t.text4} />
      ) : null}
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
  const { workers, progress, refresh } = useBotList();
  const active = workers.find((worker) => worker.state === 'connected');
  return (
    <View className="flex-1 bg-mv-window-bg">
      <NavBar back title="Bots" testID="bots-nav" onBackPress={() => router.back()} />
      <ScrollView
        contentContainerStyle={{ paddingTop: 16, paddingBottom: 44 }}
        refreshControl={<RefreshControl refreshing={progress === 'loading'} onRefresh={refresh} />}
      >
        {progress === 'error' && (
          <Pressable testID="bots-retry" accessibilityRole="button" onPress={refresh} className="min-h-11 px-5 pb-4">
            <Text className="text-mv-15 text-mv-text">Some conversations couldn’t load. Tap to retry.</Text>
          </Pressable>
        )}
        {progress === 'done' && active && !active.projects.length && (
          <Text className="px-5 pb-4 text-mv-15 text-mv-text-2">
            No bot conversations on {active.server.label} yet.
          </Text>
        )}
        {workers.map((worker) =>
          worker.projects.map((project) => (
            <ProjectGroup key={JSON.stringify([worker.origin, project.id])} worker={worker} project={project} />
          )),
        )}
        <Group header="Workers" footer="Pocket connects to one worker at a time." testID="bot-workers">
          {workers.map((worker, index) => (
            <Fragment key={worker.origin}>
              {index > 0 && <Divider />}
              <Row worker={worker} />
            </Fragment>
          ))}
        </Group>
      </ScrollView>
    </View>
  );
}
