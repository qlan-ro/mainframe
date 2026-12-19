import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { BotNotice } from '../components/bots/BotNotice';
import { BotThread } from '../components/bots/BotThread';
import { EmbeddedChat } from '../components/chat/embed/EmbeddedChat';
import { useBotWorkers, type BotWorker } from '../hooks/useBotWorkers';
import {
  assertWorker,
  conversationKey,
  openFailure,
  resolveBotChat,
  readWorkerBotChat,
  type BotProject,
  type Conversation,
  type OpenFailure,
} from '../lib/project-bots';
import { switchServer } from '../lib/switch-server';
import { getActiveServerEpoch, useServersStore } from '../store/servers';
import { useChatsStore } from '../store/chats';

interface Selection {
  worker: BotWorker;
  project: BotProject;
  bot: Conversation;
}

const repairCopy = (label: string) => `Pair ${label} again, then open this conversation from Bots.`;

function Thread({
  worker: { origin, server },
  project,
  bot,
  onFailure,
}: Selection & { onFailure: (failure: OpenFailure) => void }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const epoch = getActiveServerEpoch();
    void resolveBotChat(server, origin, project, bot, controller.signal).then(
      (chat) => {
        if (controller.signal.aborted || epoch !== getActiveServerEpoch()) return;
        useChatsStore.getState().addChat(chat);
        setOpen(true);
      },
      (error) => {
        if (!controller.signal.aborted) onFailure(openFailure(error));
      },
    );
    return () => controller.abort();
  }, [server, origin, project, bot, onFailure]);

  useFocusEffect(
    useCallback(() => {
      if (!open) return;
      const { focusChat } = useChatsStore.getState();
      focusChat(bot.chatId);
      const epoch = getActiveServerEpoch();
      return () => {
        if (epoch === getActiveServerEpoch() && useChatsStore.getState().focusedChatId === bot.chatId) focusChat(null);
      };
    }, [open, bot.chatId]),
  );

  if (!open) return <BotNotice message={`Opening ${bot.title} on ${server.label}…`} />;
  const subtitle = [project.name, server.label, bot.shared && 'Shared with the project'].filter(Boolean).join(' · ');
  const draftKey = conversationKey(origin, project, bot);
  return (
    <BotThread.Provider value={{ name: bot.name, title: bot.title, subtitle, draftKey }}>
      <EmbeddedChat chatId={bot.chatId} readOnly={false} />
    </BotThread.Provider>
  );
}

function useForeignSwitch() {
  const [initialEpoch] = useState(getActiveServerEpoch);
  const [stale, setStale] = useState(false);
  const ownSwitch = useRef(false);
  useEffect(() => {
    if (getActiveServerEpoch() !== initialEpoch) setStale(true);
    return useServersStore.subscribe((state, previous) => {
      if (state.activeId !== previous.activeId && !ownSwitch.current) setStale(true);
    });
  }, [initialEpoch]);
  const switchTo = useCallback((id: string) => {
    ownSwitch.current = true;
    try {
      return switchServer(id);
    } finally {
      ownSwitch.current = false;
    }
  }, []);
  return { stale, switchTo };
}

function useOpening({ worker: { server, origin }, project, bot }: Selection) {
  const [failure, setFailure] = useState<OpenFailure | null>(null);
  const [attempt, setAttempt] = useState(0);
  const { stale, switchTo } = useForeignSwitch();
  const active = useServersStore((s) => s.activeId === server.id);
  const status = useServersStore((s) => s.status[server.id]);
  const connected = active && status === 'connected';
  const retry = useCallback(() => {
    setFailure(null);
    setAttempt((n) => n + 1);
  }, []);

  const wasConnected = useRef(connected);
  useEffect(() => {
    const reconnected = connected && !wasConnected.current;
    wasConnected.current = connected;
    if (reconnected && failure === 'offline') retry();
  }, [connected, failure, retry]);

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
        return switchTo(server.id);
      })
      .catch((error) => {
        if (!controller.signal.aborted) setFailure(openFailure(error));
      });
    return () => controller.abort();
  }, [server, origin, project, bot, attempt, switchTo]);

  return { failure, setFailure, retry, active, status, connected, stale };
}

function Opening(selection: Selection) {
  const { server } = selection.worker;
  const { failure, setFailure, retry, active, status, connected, stale } = useOpening(selection);
  if (failure === 'repair' || (active && status === 'needs-repair'))
    return <BotNotice message={repairCopy(server.label)} />;
  if (failure === 'unavailable' || stale) {
    return <BotNotice message={`This conversation is unavailable on ${server.label}. Go back and refresh Bots.`} />;
  }
  if (failure === 'offline' || (active && status === 'unreachable')) {
    const next = active ? `${selection.bot.title} opens when it reconnects.` : 'Retry when it is back online.';
    return <BotNotice message={`${server.label} is offline. ${next}`} onRetry={retry} />;
  }
  if (connected) return <Thread {...selection} onFailure={setFailure} />;
  return <BotNotice message={`Connecting to ${server.label}…`} />;
}

export default function BotChatScreen() {
  const { workerId, origin, projectId, botId, chatId } = useLocalSearchParams<{
    workerId: string;
    origin: string;
    projectId: string;
    botId: string;
    chatId: string;
  }>();
  const worker = useBotWorkers().find((item) => item.server.id === workerId);
  const [selection] = useState(() => {
    if (worker?.origin !== origin) return null;
    const project = worker.projects.find((item) => item.id === projectId);
    const bot = project?.conversations.find((item) => item.botId === botId && item.chatId === chatId);
    return project && bot ? { worker, project, bot } : null;
  });
  if (!selection) return <BotNotice message="Go back to Bots and refresh the list of conversations." />;
  if (!worker || worker.state === 'needs-repair' || selection.worker.origin !== worker.origin) {
    return <BotNotice message={repairCopy(selection.worker.server.label)} />;
  }
  return <Opening {...selection} />;
}
