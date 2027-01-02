import { fetch } from 'expo/fetch';
import { createAutomationsApi } from '@qlan-ro/mainframe-client-core/api/automations';
import { createChatsApi } from '@qlan-ro/mainframe-client-core/api/chats';
import { createProjectBotsApi, isOpenHandoff, NO_PROJECT } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { createSessionMovesApi } from '@qlan-ro/mainframe-client-core/api/session-moves';
import { createProjectsApi } from '@qlan-ro/mainframe-client-core/api/projects';
import { ApiRequestError, createHttpClient } from '@qlan-ro/mainframe-client-core/api/http';
import type { ClientFetch } from '@qlan-ro/mainframe-client-core/api/http-port';
import { sessionStatus, type SessionStatus } from '@qlan-ro/mainframe-client-core/sessions/view-model/session-status';
import type { BotFace, Chat, Project, ProjectBot } from '@qlan-ro/mainframe-types';
import { getActiveServerEpoch, useServersStore, type Server } from '../store/servers';
import { getToken, normalizeUrl } from './auth';
import { listedMobileSessions } from './session-list';
import { useTokenRevisions } from './token-store';
import { ConversationUnavailableError, directoryDenied, PairingChangedError, pairingRejected } from './worker-failures';

export type Conversation = {
  chatId: string;
  /** The daemon's project for the chat, checked again before it opens. */
  projectId: string;
  title: string;
  waitingReason?: Chat['waitingReason'];
} & (
  | {
      kind: 'assistant' | 'coordinator' | 'bot';
      botId: string;
      name: string;
      face: BotFace;
      shared: boolean;
      status?: SessionStatus;
    }
  | { kind: 'session'; status: SessionStatus; updatedAt: number }
);

const RECENT = 100;

export function workerKey(server: Server, revision: number) {
  return JSON.stringify([server.id, server.host, server.pairedAt, revision]);
}

export function assertWorker(server: Server, origin: string) {
  const { servers, status } = useServersStore.getState();
  const current = servers.find((item) => item.id === server.id);
  if (!current || workerKey(current, useTokenRevisions.getState()[server.id] ?? 0) !== origin) {
    throw new PairingChangedError('Worker pairing changed');
  }
  if (status[server.id] === 'needs-repair') throw new ApiRequestError('Pair this worker again', [], 401);
}

async function workerHttp(server: Server, origin: string, signal: AbortSignal) {
  function check() {
    if (signal.aborted) throw new Error('Request cancelled');
    assertWorker(server, origin);
  }
  check();
  const token = await getToken(server.id);
  check();
  if (!token) throw new ApiRequestError('Pair this worker again', [], 401);
  const baseUrl = normalizeUrl(server.host).replace(/\/+$/, '');
  const fetchChecked: ClientFetch = async (url, init) => {
    check();
    if (new URL(url).origin !== new URL(baseUrl).origin)
      throw new ConversationUnavailableError('Worker origin changed');
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal.addEventListener('abort', abort);
    const timeout = setTimeout(abort, 8000);
    try {
      const response = await fetch(url, {
        method: init.method,
        headers: init.headers,
        signal: controller.signal,
        redirect: 'error',
        credentials: 'omit',
      });
      check();
      if (response.url && new URL(response.url).origin !== new URL(baseUrl).origin) {
        throw new ConversationUnavailableError('Worker origin changed');
      }
      const body = await response.text();
      check();
      return {
        ok: response.ok,
        status: response.status,
        headers: response.headers,
        json: async () => JSON.parse(body),
        text: async () => body,
      };
    } finally {
      clearTimeout(timeout);
      signal.removeEventListener('abort', abort);
    }
  };
  return {
    http: createHttpClient({ getBaseUrl: () => baseUrl, getToken: () => token }, fetchChecked),
    fetchChecked,
    check,
  };
}

async function ownWorker(server: Server, signal: AbortSignal) {
  return workerHttp(server, workerKey(server, useTokenRevisions.getState()[server.id] ?? 0), signal);
}

/** Rejects when the worker can't say. */
export async function workerHas(server: Server, what: 'chat' | 'run', id: string, signal: AbortSignal) {
  const { http } = await ownWorker(server, signal);
  try {
    if (what === 'chat') return (await chatsApi(http).getChat(0, id)).id === id;
    return (await createAutomationsApi(http).getAutomationRun(id)).run.id === id;
  } catch (error) {
    if (directoryDenied(error)) return false;
    throw error;
  }
}

/** Any chat of a paired worker, whichever one the app is connected to. */
export async function readChatOn(server: Server, chatId: string) {
  const { http } = await ownWorker(server, new AbortController().signal);
  return chatsApi(http).getChat(0, chatId);
}

/** The project's folder on its worker. */
export async function projectPathOn(server: Server, projectId: string): Promise<string | undefined> {
  const { http, fetchChecked } = await ownWorker(server, new AbortController().signal);
  return (await createProjectsApi(http, fetchChecked).getProjects(0)).find(({ id }) => id === projectId)?.path;
}

/** The id a push or a move link names this worker by, kept so a push finds its worker without asking. */
export async function workerIdentity(server: Server, signal: AbortSignal): Promise<string> {
  const { http } = await ownWorker(server, signal);
  const { id } = await createSessionMovesApi(http, 0).identity();
  if (server.workerId !== id) useServersStore.getState().setWorkerId(server.id, id);
  return id;
}

/** The shared project a desktop said this one is a copy of. An older worker can't say. */
export async function cloudProjectOf(server: Server, projectId: string): Promise<string | null> {
  const { http, fetchChecked } = await ownWorker(server, new AbortController().signal);
  try {
    return (await createProjectsApi(http, fetchChecked).getCloudLink(0, projectId)).cloudProjectId;
  } catch (error) {
    if (directoryDenied(error)) return null;
    throw error;
  }
}

function botConversation(projectId: string, bot: ProjectBot): Conversation[] {
  const { id: botId, chatId, name, face, shared } = bot;
  if (!chatId) return [];
  const base = { chatId, projectId, botId, name, face, shared };
  if (!bot.coordinator) return [{ ...base, kind: 'bot', title: name }];
  if (projectId === NO_PROJECT) return [{ ...base, kind: 'assistant', title: 'Personal assistant' }];
  return [{ ...base, kind: 'coordinator', title: name }];
}

type BotsApi = ReturnType<typeof createProjectBotsApi>;
type WorkerHttp = Awaited<ReturnType<typeof workerHttp>>;

const chatsApi = (http: WorkerHttp['http']) =>
  createChatsApi(
    http,
    (init) => new URLSearchParams(init),
    (url) => url,
  );

async function listSessions(http: WorkerHttp['http']): Promise<{ sessions: Conversation[]; hasOlder: boolean }> {
  const chats = await chatsApi(http).listChats(0, { includeTemporary: true, recent: RECENT });
  const sessions = listedMobileSessions(chats).map(({ id, title, custom }): Conversation => ({
    kind: 'session',
    chatId: id,
    projectId: custom.projectId,
    title: title ?? 'Untitled session',
    status: sessionStatus(custom),
    waitingReason: custom.waitingReason,
    updatedAt: custom.updatedAt,
  }));
  return { sessions, hasOlder: chats.length >= RECENT };
}

/** A coordinator's proposal waits for an answer in its chat. The session list says so for the chats it holds. */
async function hasOpenProposal(api: BotsApi, projectId: string, { kind, chatId }: Conversation) {
  if (kind !== 'coordinator') return false;
  const proposals = await api.handoffs(0, projectId, chatId).catch(() => []);
  return proposals.some(isOpenHandoff);
}

async function listBots(api: BotsApi, projectId: string, sessions: Conversation[]): Promise<Conversation[]> {
  const { bots } = await api.list(0, projectId);
  const conversations = bots.flatMap((bot) => botConversation(projectId, bot));
  return Promise.all(
    conversations.map(async (conversation): Promise<Conversation> => {
      const listed = sessions.find(({ chatId }) => chatId === conversation.chatId);
      const waits = !listed && (await hasOpenProposal(api, projectId, conversation));
      return {
        ...conversation,
        status: listed?.status ?? (waits ? 'needs-you' : 'idle'),
        waitingReason: listed?.waitingReason,
      };
    }),
  );
}

/** Null when this part of the list couldn't be read. A lost pairing or a denied part is not a failure to retry. */
async function part<T>(read: Promise<T>, denied: T): Promise<T | null> {
  try {
    return await read;
  } catch (error) {
    if (pairingRejected(error)) throw error;
    return directoryDenied(error) ? denied : null;
  }
}

/** `cloudProjectId` names the shared project this one is a copy of. */
type ListedProject = Pick<Project, 'id' | 'name' | 'pinnedAt' | 'hidden'> & { cloudProjectId?: string | null };

export type WorkerListing = {
  projects: ListedProject[];
  bots: Record<string, Conversation[]>;
  sessions: Conversation[];
  /** The worker may have sessions older than the ones it listed, which it counts across its projects. */
  hasOlder: boolean;
};

/** An older worker can't say what a project is a copy of. */
async function listProjects(api: ReturnType<typeof createProjectsApi>, known: WorkerListing | undefined) {
  const projects = await api.getProjects(0);
  return Promise.all(
    projects.map(async ({ id, name, pinnedAt, hidden }): Promise<ListedProject> => {
      const last = known?.projects.find((project) => project.id === id)?.cloudProjectId;
      const link = await api.getCloudLink(0, id).catch(() => null);
      return { id, name, pinnedAt, hidden, cloudProjectId: link ? link.cloudProjectId : last };
    }),
  );
}

/** Parts that couldn't be read keep what `known` had. */
export async function listWorker(
  server: Server,
  origin: string,
  known: WorkerListing | undefined,
  signal: AbortSignal,
) {
  const { http, fetchChecked, check } = await workerHttp(server, origin, signal);
  const projects = await listProjects(createProjectsApi(http, fetchChecked), known);
  const listed = await part(listSessions(http), { sessions: [], hasOlder: false });
  const api = createProjectBotsApi(http);
  const bots: WorkerListing['bots'] = {};
  let incomplete = listed === null;
  for (const id of [NO_PROJECT, ...projects.map((project) => project.id)]) {
    check();
    const found = await part(listBots(api, id, listed?.sessions ?? []), []);
    if (!found) incomplete = true;
    bots[id] = found ?? known?.bots[id] ?? [];
  }
  check();
  const { sessions, hasOlder } = listed ?? known ?? { sessions: [], hasOlder: false };
  return { listing: { projects, bots, sessions, hasOlder }, incomplete };
}

async function verifyBot(http: WorkerHttp['http'], conversation: Conversation) {
  if (conversation.kind === 'session') return;
  const { bots } = await createProjectBotsApi(http).list(0, conversation.projectId);
  const current = bots.find((item) => item.id === conversation.botId);
  if (!current || current.chatId !== conversation.chatId || current.shared !== conversation.shared) {
    throw new ConversationUnavailableError('The chat changed');
  }
}

/** Reads the chat from its own worker, whichever worker the app is connected to. */
export async function readWorkerChat(server: Server, origin: string, conversation: Conversation, signal: AbortSignal) {
  const { http, check } = await workerHttp(server, origin, signal);
  await verifyBot(http, conversation);
  check();
  const chat = await chatsApi(http).getChat(0, conversation.chatId);
  check();
  const moved = chat.id !== conversation.chatId || chat.projectId !== conversation.projectId;
  if (moved || chat.status === 'archived' || (chat.delegation && conversation.kind !== 'session')) {
    throw new ConversationUnavailableError('The session is unavailable');
  }
  return chat;
}

/** Like `readWorkerChat`, for the connected worker: fails when the connection changes on the way. */
export async function resolveChat(server: Server, origin: string, conversation: Conversation, signal: AbortSignal) {
  const epoch = getActiveServerEpoch();
  const guard = () => {
    assertWorker(server, origin);
    const { activeId, status } = useServersStore.getState();
    if (activeId !== server.id || status[server.id] !== 'connected' || getActiveServerEpoch() !== epoch) {
      throw new Error('Worker disconnected');
    }
  };
  guard();
  const chat = await readWorkerChat(server, origin, conversation, signal);
  guard();
  return chat;
}
