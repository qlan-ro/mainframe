import { fetch } from 'expo/fetch';
import { createChatsApi } from '@qlan-ro/mainframe-client-core/api/chats';
import { createProjectBotsApi } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { createProjectsApi } from '@qlan-ro/mainframe-client-core/api/projects';
import { ApiRequestError, createHttpClient } from '@qlan-ro/mainframe-client-core/api/http';
import type { ClientFetch } from '@qlan-ro/mainframe-client-core/api/http-port';
import type { ProjectBot } from '@qlan-ro/mainframe-types';
import { getActiveServerEpoch, useServersStore, type Server } from '../store/servers';
import { getToken, normalizeUrl } from './auth';
import { useTokenRevisions } from './token-store';

export type Conversation = {
  botId: string;
  chatId: string;
  name: string;
  title: string;
  shared: boolean;
};

class PairingChangedError extends Error {}
class ConversationUnavailableError extends Error {}

export type BotProject = {
  id: string;
  name: string;
  conversations: Conversation[];
};

export function workerKey(server: Server, revision: number) {
  return JSON.stringify([server.id, server.host, server.pairedAt, revision]);
}

export function conversationKey(origin: string, project: BotProject, bot: Conversation) {
  return JSON.stringify([origin, project.id, bot.botId, bot.chatId]);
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

export function pairingRejected(error: unknown) {
  return error instanceof ApiRequestError && error.status === 401;
}

export function directoryDenied(error: unknown) {
  return error instanceof ApiRequestError && [403, 404].includes(error.status);
}

export type OpenFailure = 'offline' | 'unavailable' | 'repair';

export function openFailure(error: unknown): OpenFailure {
  if (error instanceof PairingChangedError || pairingRejected(error)) return 'repair';
  if (error instanceof ConversationUnavailableError || directoryDenied(error)) return 'unavailable';
  return 'offline';
}

function conversation(bot: ProjectBot): Conversation[] {
  return bot.chatId
    ? [
        {
          botId: bot.id,
          chatId: bot.chatId,
          name: bot.name,
          title: bot.coordinator ? `Home · ${bot.name}` : bot.name,
          shared: bot.shared,
        },
      ]
    : [];
}

export async function listBotProjects(server: Server, origin: string, signal: AbortSignal) {
  const { http, fetchChecked, check } = await workerHttp(server, origin, signal);
  const projects = await createProjectsApi(http, fetchChecked).getProjects(0);
  const api = createProjectBotsApi(http);
  const directory: BotProject[] = [];
  const failed: string[] = [];
  for (const { id, name } of projects) {
    check();
    try {
      const { bots } = await api.list(0, id);
      const conversations = bots.flatMap(conversation);
      if (conversations.length) directory.push({ id, name, conversations });
    } catch (error) {
      if (pairingRejected(error)) throw error;
      if (!directoryDenied(error)) failed.push(id);
    }
  }
  check();
  return { projects: directory, failed };
}

async function verifyBot(http: ReturnType<typeof createHttpClient>, project: BotProject, bot: Conversation) {
  const { bots } = await createProjectBotsApi(http).list(0, project.id);
  const current = bots.find((item) => item.id === bot.botId);
  if (!current || current.chatId !== bot.chatId || current.shared !== bot.shared) {
    throw new ConversationUnavailableError('Conversation changed');
  }
}

export async function readWorkerBotChat(
  server: Server,
  origin: string,
  project: BotProject,
  bot: Conversation,
  signal: AbortSignal,
) {
  const { http, check } = await workerHttp(server, origin, signal);
  await verifyBot(http, project, bot);
  check();
  const chat = await createChatsApi(
    http,
    (init) => new URLSearchParams(init),
    (url) => url,
  ).getChat(0, bot.chatId);
  check();
  if (chat.id !== bot.chatId || chat.projectId !== project.id || chat.status === 'archived' || chat.delegation) {
    throw new ConversationUnavailableError('Conversation unavailable');
  }
  return chat;
}

export async function resolveBotChat(
  server: Server,
  origin: string,
  project: BotProject,
  bot: Conversation,
  signal: AbortSignal,
) {
  const epoch = getActiveServerEpoch();
  const guard = () => {
    assertWorker(server, origin);
    const { activeId, status } = useServersStore.getState();
    if (activeId !== server.id || status[server.id] !== 'connected' || getActiveServerEpoch() !== epoch) {
      throw new Error('Worker disconnected');
    }
  };
  guard();
  const chat = await readWorkerBotChat(server, origin, project, bot, signal);
  guard();
  return chat;
}
