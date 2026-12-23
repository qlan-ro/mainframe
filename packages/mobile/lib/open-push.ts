import { router } from 'expo-router';
import { Alert } from 'react-native';
import { useChatsStore } from '../store/chats';
import { useServersStore, type Server } from '../store/servers';
import { ensureAuthReady } from './auth';
import { switchServer } from './switch-server';
import { workerHasChat } from './worker-projects';

type Answer = { server: Server; has: boolean | 'unknown' };

function show(chatId: string) {
  // Reset any pushed chat screens so the back stack stays
  // sessions → chat (rather than chat → chat → ... → chat).
  if (router.canDismiss()) router.dismissAll();
  router.push(`/chat/${chatId}`);
}

async function ask(server: Server, chatId: string): Promise<Answer> {
  const has = await workerHasChat(server, chatId, new AbortController().signal).catch(() => 'unknown' as const);
  return { server, has };
}

/** The worker in use first: with one worker, or most of the time, nobody else is asked. */
async function findWorker(chatId: string): Promise<{ found?: Server; unknown: Server[] }> {
  const { servers, activeId, disconnected } = useServersStore.getState();
  const reachable = servers.filter(({ id }) => !disconnected.includes(id));
  const active = reachable.find(({ id }) => id === activeId);
  const first = active && (await ask(active, chatId));
  if (first?.has === true) return { found: active, unknown: [] };
  const others = await Promise.all(reachable.filter((s) => s !== active).map((server) => ask(server, chatId)));
  const answers = first ? [first, ...others] : others;
  return {
    found: answers.find(({ has }) => has === true)?.server,
    unknown: answers.filter(({ has }) => has === 'unknown').map(({ server }) => server),
  };
}

let latest = 0;

/** Opens the chat a push is about on the worker that has it. The push itself doesn't name its worker. */
export async function openPushedChat(chatId: string): Promise<void> {
  const tap = ++latest;
  await ensureAuthReady();
  if (useChatsStore.getState().chats.some((chat) => chat.id === chatId)) return show(chatId);
  const { found, unknown } = await findWorker(chatId);
  if (tap !== latest) return;
  if (found) {
    if (found.id !== useServersStore.getState().activeId) await switchServer(found.id);
    return show(chatId);
  }
  const message = unknown.length
    ? `It may be on ${unknown.map(({ label }) => label).join(' or ')}, which can’t be reached now. Try again from Projects.`
    : 'None of your connected workers has it any more.';
  Alert.alert('Couldn’t open this chat', message);
}
