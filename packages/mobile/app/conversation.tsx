import { useCallback, useEffect, useRef, useState } from 'react';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { NO_PROJECT } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { EmbeddedChat } from '../components/chat/embed/EmbeddedChat';
import { ConversationNotice } from '../components/conversations/ConversationNotice';
import { OpenedConversation } from '../components/conversations/OpenedConversation';
import { useWorkers, type Worker } from '../hooks/useWorkers';
import { assertWorker, readWorkerChat, resolveChat, type Conversation } from '../lib/worker-projects';
import { openFailure, type OpenFailure } from '../lib/worker-failures';
import { placedTitle } from '../lib/project-groups';
import { connectWorker, switchServer } from '../lib/switch-server';
import { getActiveServerEpoch, useServersStore } from '../store/servers';
import { useChatsStore } from '../store/chats';

interface Selection {
  worker: Worker;
  conversation: Conversation;
  /** Named by the list, which joins one project across workers. */
  project: string;
}

const repairCopy = (label: string) => `Pair ${label} again, then open this session from Projects.`;

function useConversationFocus(open: boolean, chatId: string) {
  useFocusEffect(
    useCallback(() => {
      if (!open) return;
      const { focusChat } = useChatsStore.getState();
      focusChat(chatId);
      const epoch = getActiveServerEpoch();
      return () => {
        if (epoch === getActiveServerEpoch() && useChatsStore.getState().focusedChatId === chatId) focusChat(null);
      };
    }, [open, chatId]),
  );
}

function Thread({
  worker: { origin, server },
  project,
  conversation,
  connected,
  onFailure,
  onOpen,
}: Selection & { connected: boolean; onFailure: (failure: OpenFailure) => void; onOpen: () => void }) {
  const [open, setOpen] = useState(false);
  const { chatId, kind } = conversation;
  const title = placedTitle(conversation, project);
  const params = { workerId: server.id, origin, chatId, project };
  const reopen = () => router.push({ pathname: '/conversation', params });
  const task = useChatsStore((s) => s.chats.find((chat) => chat.id === chatId)?.delegation != null);
  useEffect(() => {
    const controller = new AbortController();
    const epoch = getActiveServerEpoch();
    void resolveChat(server, origin, conversation, controller.signal).then(
      (chat) => {
        if (controller.signal.aborted || epoch !== getActiveServerEpoch()) return;
        const store = useChatsStore.getState();
        const listed = store.chats.find((row) => row.id === chat.id);
        if (!listed) store.addChat(chat);
        else if (listed.updatedAt < chat.updatedAt) store.applyChatSnapshot(chat);
        setOpen(true);
        onOpen();
      },
      (error) => {
        if (!controller.signal.aborted) onFailure(openFailure(error));
      },
    );
    return () => controller.abort();
  }, [server, origin, conversation, onFailure, onOpen]);

  useConversationFocus(open, chatId);

  if (!open) return <ConversationNotice message={`Opening ${title} on ${server.label}…`} />;
  const bot = kind === 'session' ? undefined : conversation;
  const session =
    !bot && !task && connected
      ? { project, projectId: conversation.projectId, worker: server.label, chatId }
      : undefined;
  const place = bot && conversation.projectId !== NO_PROJECT ? project : undefined;
  const subtitle = [!place && project, server.label, bot?.shared && 'Shared with the project']
    .filter(Boolean)
    .join(' · ');
  return (
    <OpenedConversation.Provider
      value={{ name: bot?.name, project: place, title: bot && title, subtitle, reopen, session }}
    >
      <EmbeddedChat chatId={chatId} readOnly={task} />
    </OpenedConversation.Provider>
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

function useOpening({ worker: { server, origin }, conversation }: Selection) {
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
    void readWorkerChat(server, origin, conversation, controller.signal)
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
  }, [server, origin, conversation, attempt, switchTo]);

  return { failure, setFailure, retry, active, status, connected, stale };
}

function Opening(selection: Selection) {
  const { server } = selection.worker;
  const [opened, setOpened] = useState(false);
  const onOpen = useCallback(() => setOpened(true), []);
  const { failure, setFailure, retry, active, status, connected, stale } = useOpening(selection);
  if (failure === 'repair' || (active && status === 'needs-repair'))
    return <ConversationNotice message={repairCopy(server.label)} />;
  if (failure === 'unavailable' || stale) {
    return (
      <ConversationNotice message={`This session is unavailable on ${server.label}. Go back and refresh Projects.`} />
    );
  }
  const title = placedTitle(selection.conversation, selection.project);
  const next = active ? `${title} opens when it reconnects.` : 'Retry when it is back online.';
  const offline = `${server.label} is offline. ${next}`;
  if (!opened && (failure === 'offline' || (active && status === 'unreachable')))
    return <ConversationNotice message={offline} onAction={retry} />;
  if (opened || connected)
    return <Thread {...selection} connected={connected} onFailure={setFailure} onOpen={onOpen} />;
  return <ConversationNotice message={`Connecting to ${server.label}…`} />;
}

type Params = { workerId: string; origin: string; chatId: string; project: string };

function find(worker: Worker | undefined, chatId: string) {
  const { bots, sessions } = worker?.listing ?? { bots: {}, sessions: [] };
  return [...Object.values(bots).flat(), ...sessions].find((item) => item.chatId === chatId);
}

export default function ConversationScreen() {
  const { workerId, origin, chatId, project } = useLocalSearchParams<Params>();
  const worker = useWorkers().find((item) => item.server.id === workerId);
  const [selection] = useState<Selection | null>(() => {
    const conversation = worker?.origin === origin ? find(worker, chatId) : undefined;
    return worker && conversation ? { worker, conversation, project } : null;
  });
  if (!selection) return <ConversationNotice message="Go back to Projects and refresh the list." />;
  const { label, id } = selection.worker.server;
  if (!worker || worker.state === 'needs-repair' || selection.worker.origin !== worker.origin) {
    return <ConversationNotice message={repairCopy(label)} />;
  }
  if (worker.state === 'disconnected') {
    const title = placedTitle(selection.conversation, selection.project);
    const message = `${label} is disconnected from this phone. Connect it to open ${title}.`;
    return <ConversationNotice message={message} action="Connect" onAction={() => connectWorker(id)} />;
  }
  return <Opening {...selection} />;
}
