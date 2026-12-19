import { useCallback, useEffect, useState } from 'react';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { BotThread } from '../components/bots/BotThread';
import { EmbeddedChat } from '../components/chat/embed/EmbeddedChat';
import { NavBar } from '../components/ui/nav-bar';
import { Text } from '../components/ui/text';
import { useBotWorkers, type BotWorker } from '../hooks/useBotWorkers';
import { conversationKey, resolveBotChat, type BotProject, type Conversation } from '../lib/project-bots';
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
    let cancelled = false;
    void resolveBotChat(origin, project, bot).then(
      (chat) => {
        if (cancelled) return;
        useChatsStore.getState().addChat(chat);
        setState('open');
      },
      () => {
        if (!cancelled) setState('failed');
      },
    );
    return () => {
      cancelled = true;
    };
  }, [origin, project, bot]);

  useFocusEffect(
    useCallback(() => {
      if (state !== 'open') return;
      const { focusChat } = useChatsStore.getState();
      focusChat(bot.chatId);
      return () => focusChat(null);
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

export default function BotChatScreen() {
  const { workerId, projectId, botId, chatId } = useLocalSearchParams<{
    workerId: string;
    projectId: string;
    botId: string;
    chatId: string;
  }>();
  const worker = useBotWorkers().find((item) => item.server.id === workerId);
  const [origin] = useState(worker?.origin);
  const project = worker?.projects.find((item) => item.id === projectId);
  const bot = project?.conversations.find((item) => item.botId === botId && item.chatId === chatId);
  if (!worker || worker.origin !== origin || !project || !bot) {
    return <Notice message="Go back to Bots and refresh the list of conversations." />;
  }
  if (worker.state !== 'connected') {
    return (
      <Notice
        message={
          worker.state === 'connecting'
            ? `Connecting to ${worker.server.label}…`
            : `Go back to Bots and reconnect to ${worker.server.label}.`
        }
      />
    );
  }
  return <Thread key={conversationKey(origin, project, bot)} worker={worker} project={project} bot={bot} />;
}
