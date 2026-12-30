import { router } from 'expo-router';
import { Alert } from 'react-native';
import type { MovedTo } from '@qlan-ro/mainframe-types';
import { useChatsStore } from '../store/chats';
import { useServersStore, type Server } from '../store/servers';
import { ensureAuthReady } from './auth';
import { switchServer } from './switch-server';
import { workerHas, workerIdentity } from './worker-projects';

const WORKER_LINK = 'worker:';

type Answer = { server: Server; has: boolean | 'unknown' };

type Target = { what: 'chat' | 'run'; id: string } | { what: 'sessions' };

type PushedItem = Exclude<Target, { what: 'sessions' }>;

function show(target: Target) {
  // Reset any pushed chat screens so the back stack stays
  // sessions → chat (rather than chat → chat → ... → chat).
  if (router.canDismiss()) router.dismissAll();
  if (target.what === 'sessions') router.navigate('/(tabs)/sessions');
  else router.push(`/${target.what}/${target.id}`);
}

async function ask(server: Server, { what, id }: PushedItem): Promise<Answer> {
  const has = await workerHas(server, what, id, new AbortController().signal).catch(() => 'unknown' as const);
  return { server, has };
}

/** The worker in use first: with one worker, or most of the time, nobody else is asked. */
async function findWorker(target: PushedItem, servers: Server[]): Promise<{ found?: Server; unknown: Server[] }> {
  const active = servers.find(({ id }) => id === useServersStore.getState().activeId);
  const first = active && (await ask(active, target));
  if (first?.has === true) return { found: active, unknown: [] };
  const others = await Promise.all(servers.filter((s) => s !== active).map((server) => ask(server, target)));
  const answers = first ? [first, ...others] : others;
  return {
    found: answers.find(({ has }) => has === true)?.server,
    unknown: answers.filter(({ has }) => has === 'unknown').map(({ server }) => server),
  };
}

const connected = () => {
  const { servers, disconnected } = useServersStore.getState();
  return servers.filter(({ id }) => !disconnected.includes(id));
};

/** One worker can be paired under several addresses: the one in use, else the newest that isn't disconnected. */
export function sentBy(workerId: string): Server | undefined {
  const { servers, activeId, disconnected } = useServersStore.getState();
  const rank = ({ id }: Server) => (disconnected.includes(id) ? 0 : id === activeId ? 2 : 1);
  return servers
    .filter((server) => server.workerId === workerId)
    .sort((a, b) => rank(b) - rank(a) || b.pairedAt - a.pairedAt)[0];
}

/** The paired worker that calls itself `workerId`. When none is known to, each says again who it is. */
async function namedWorker(workerId: string): Promise<Server | undefined> {
  const known = sentBy(workerId);
  if (known) return known;
  await Promise.all(
    connected().map((server) => workerIdentity(server, new AbortController().signal).catch(() => null)),
  );
  return sentBy(workerId);
}

const refuse = ({ what }: Target, message: string) =>
  Alert.alert(`Couldn’t open ${what === 'sessions' ? 'these' : 'this'} ${what}`, message);
let latest = 0;

async function openOn(server: Server, target: Target) {
  const { activeId, disconnected } = useServersStore.getState();
  const there = target.what === 'sessions' ? 'They are' : 'It is';
  if (disconnected.includes(server.id))
    return refuse(
      target,
      `${there} on ${server.label}, which is disconnected from this phone. Connect it in Settings first.`,
    );
  const tap = latest;
  if (server.id !== activeId) {
    const switched = await switchServer(server.id).then(
      () => true,
      () => false,
    );
    if (tap !== latest) return;
    if (!switched)
      return refuse(target, `${there} on ${server.label}, which can’t be reached now. Try again from Projects.`);
  }
  show(target);
}

/**
 * Opens the chat an original became. Nobody asked for it, so nothing happens while its worker isn't known,
 * connected and answering, or once `open` says the original has left the screen.
 */
export async function followMove({ to, chatId }: MovedTo, open: () => boolean): Promise<void> {
  if (!chatId || !to.startsWith(WORKER_LINK)) return;
  const tap = latest;
  const server = await namedWorker(to.slice(WORKER_LINK.length));
  if (!server || useServersStore.getState().disconnected.includes(server.id)) return;
  const target: PushedItem = { what: 'chat', id: chatId };
  const { has } = await ask(server, target);
  if (has === true && tap === latest && open()) await openOn(server, target);
}

/** Opens what a push is about on the worker that sent it, or on the one that has it when the push doesn't say. */
async function openPushed(target: PushedItem, workerId?: string): Promise<void> {
  const tap = ++latest;
  await ensureAuthReady();
  const named = workerId === undefined ? undefined : await namedWorker(workerId);
  if (tap !== latest) return;
  if (named) return openOn(named, target);
  const listed = target.what === 'chat' && useChatsStore.getState().chats.some((chat) => chat.id === target.id);
  if (!workerId && listed) return show(target);
  // A worker that calls itself something else didn't send it, even when it has a copy of the chat.
  const candidates = connected().filter((server) => !workerId || !server.workerId);
  const { found, unknown } = await findWorker(target, candidates);
  if (tap !== latest) return;
  if (found) return openOn(found, target);
  refuse(
    target,
    unknown.length
      ? `It may be on ${unknown.map(({ label }) => label).join(' or ')}, which can’t be reached now. Try again from Projects.`
      : 'None of your connected workers has it any more.',
  );
}

export const openPushedChat = (id: string, workerId?: string) => openPushed({ what: 'chat', id }, workerId);
export const openPushedRun = (id: string, workerId?: string) => openPushed({ what: 'run', id }, workerId);

/** Opens the list of sessions on the worker that sent the push, or on the one in use when that isn't known. */
export async function openPushedSessions(workerId?: string): Promise<void> {
  const tap = ++latest;
  await ensureAuthReady();
  const named = workerId === undefined ? undefined : await namedWorker(workerId);
  if (tap !== latest) return;
  if (named) await openOn(named, { what: 'sessions' });
  else show({ what: 'sessions' });
}
