import { useCallback, useEffect, useState } from 'react';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { BotThread } from '../components/bots/BotThread';
import { EmbeddedChat } from '../components/chat/embed/EmbeddedChat';
import { NavBar } from '../components/ui/nav-bar';
import { Text } from '../components/ui/text';
import { useBotWorkers, type BotWorker } from '../hooks/useBotWorkers';
import {
  assertWorker,
  conversationKey,
  resolveBotChat,
  readWorkerBotChat,
  type BotProject,
  type Conversation,
} from '../lib/project-bots';
import { switchServer } from '../lib/switch-server';
import { getActiveServerEpoch, useServersStore } from '../store/servers';
import { useChatsStore } from '../store/chats';

function Notice({ message }: { message: string }) {
  return (
    <View className="flex-1 bg-mv-window-bg">
      <NavBar back title="Bots" testID="bot-nav" onBackPress={() => router.back()} />
      <View className="flex-1 items-center justify-center px-6">
        <Text accessibilityRole="alert" className="text-center text-mv-16 text-mv-text">
          {message}
        </Text>
      </View>
    </View>
  );
}

interface ThreadProps {
  worker: BotWorker;
  project: BotProject;
  bot: Conversation;
}

function Thread({ worker: { origin, server }, project, bot }: ThreadProps) {
  const [state, setState] = useState<'loading' | 'open' | 'failed'>('loading');
  useEffect(() => {
    const controller = new AbortController();
    const epoch = getActiveServerEpoch();
    void resolveBotChat(server, origin, project, bot, controller.signal).then(
      (chat) => {
        if (controller.signal.aborted || epoch !== getActiveServerEpoch()) return;
        useChatsStore.getState().addChat(chat);
        setState('open');
      },
      () => {
        if (!controller.signal.aborted) setState('failed');
      },
    );
    return () => controller.abort();
  }, [server, origin, project, bot]);

  useFocusEffect(
    useCallback(() => {
      if (state !== 'open') return;
      const { focusChat } = useChatsStore.getState();
      focusChat(bot.chatId);
      const epoch = getActiveServerEpoch();
      return () => {
        if (epoch === getActiveServerEpoch() && useChatsStore.getState().focusedChatId === bot.chatId) focusChat(null);
      };
    }, [state, bot.chatId]),
  );

  if (state === 'loading') return <Notice message={`Opening ${bot.title} on ${server.label}…`} />;
  if (state === 'failed')
    return <Notice message={`This conversation is unavailable on ${server.label}. Go back and refresh Bots.`} />;
  const subtitle = [project.name, server.label, bot.shared && 'Shared with the project'].filter(Boolean).join(' · ');
  return (
    <BotThread.Provider value={{ title: bot.title, subtitle, draftKey: conversationKey(origin, project, bot) }}>
      <EmbeddedChat chatId={bot.chatId} readOnly={false} />
    </BotThread.Provider>
  );
}

function Opening({ worker, project, bot }: ThreadProps) {
  const { server, origin } = worker;
  const [failed, setFailed] = useState(false);
  const [openingEpoch, setOpeningEpoch] = useState(getActiveServerEpoch);
  const active = useServersStore((s) => s.activeId === server.id);
  const status = useServersStore((s) => s.status[server.id]);
  useEffect(() => {
    const { activeId, status } = useServersStore.getState();
    if (activeId === server.id && (status[server.id] === 'connected' || status[server.id] === 'connecting')) return;
    const controller = new AbortController();
    const epoch = getActiveServerEpoch();
    void readWorkerBotChat(server, origin, project, bot, controller.signal)
      .then(() => {
        if (controller.signal.aborted) return;
        if (epoch !== getActiveServerEpoch()) throw new Error('Active worker changed');
        assertWorker(server, origin);
        const switching = switchServer(server.id);
        setOpeningEpoch(getActiveServerEpoch());
        return switching;
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [server, origin, project, bot]);

  if (failed || openingEpoch !== getActiveServerEpoch() || (active && status === 'needs-repair')) {
    return <Notice message={`This conversation is unavailable on ${server.label}. Go back and refresh Bots.`} />;
  }
  if (active && status === 'connected') return <Thread worker={worker} project={project} bot={bot} />;
  if (active && status === 'unreachable')
    return <Notice message={`${server.label} is offline. Waiting to reconnect…`} />;
  return <Notice message={`Connecting to ${server.label}…`} />;
}

export default function BotChatScreen() {
  const { workerId, origin, projectId, botId, chatId } = useLocalSearchParams<{
    workerId: string;
    origin: string;
    projectId: string;
    botId: string;
    chatId: string;
  }>();
  const worker = useBotWorkers().find((item) => item.server.id === workerId && item.origin === origin);
  const [selection] = useState(() => {
    const project = worker?.projects.find((item) => item.id === projectId);
    const bot = project?.conversations.find((item) => item.botId === botId && item.chatId === chatId);
    return worker && project && bot ? { worker, project, bot } : null;
  });
  if (!selection || !worker || worker.state === 'needs-repair' || selection.worker.origin !== worker.origin) {
    return <Notice message="Go back to Bots and refresh the list of conversations." />;
  }
  return <Opening {...selection} />;
}
