import { createProjectBotsApi } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { createProjectsApi } from '@qlan-ro/mainframe-client-core/api/projects';
import type { ProjectBot } from '@qlan-ro/mainframe-types';
import { getActiveServerEpoch, useServersStore, type Server } from '../store/servers';
import { getChat } from './api';
import { withDaemon } from './daemon-http';
import { useTokenRevisions } from './token-store';

export type Conversation = {
  botId: string;
  chatId: string;
  title: string;
  shared: boolean;
};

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

function guardWorker(origin: string) {
  const epoch = getActiveServerEpoch();
  return () => {
    const { servers, activeId, status } = useServersStore.getState();
    const server = servers.find((item) => item.id === activeId);
    if (
      !server ||
      status[server.id] !== 'connected' ||
      getActiveServerEpoch() !== epoch ||
      workerKey(server, useTokenRevisions.getState()[server.id] ?? 0) !== origin
    ) {
      throw new Error('Worker disconnected');
    }
  };
}

function conversation(bot: ProjectBot): Conversation[] {
  return bot.chatId
    ? [
        {
          botId: bot.id,
          chatId: bot.chatId,
          title: bot.coordinator ? `Home · ${bot.name}` : bot.name,
          shared: bot.shared,
        },
      ]
    : [];
}

export async function listBotProjects(origin: string) {
  const guard = guardWorker(origin);
  return withDaemon(async (http, checked) => {
    const projects = await createProjectsApi(http, checked).getProjects(0);
    const api = createProjectBotsApi(http);
    const results = await Promise.allSettled(
      projects.map(async ({ id, name }) => {
        const { bots } = await api.list(0, id);
        return { id, name, conversations: bots.flatMap(conversation) };
      }),
    );
    return {
      projects: results.flatMap((result) =>
        result.status === 'fulfilled' && result.value.conversations.length ? [result.value] : [],
      ),
      incomplete: results.some((result) => result.status === 'rejected'),
    };
  }, guard);
}

export async function resolveBotChat(origin: string, project: BotProject, bot: Conversation) {
  const guard = guardWorker(origin);
  const { bots } = await withDaemon((http) => createProjectBotsApi(http).list(0, project.id), guard);
  const current = bots.find((item) => item.id === bot.botId);
  if (!current || current.chatId !== bot.chatId || current.shared !== bot.shared) {
    throw new Error('Conversation changed');
  }
  const chat = await getChat(bot.chatId, guard);
  guard();
  if (chat.id !== bot.chatId || chat.projectId !== project.id || chat.status === 'archived' || chat.delegation) {
    throw new Error('Conversation unavailable');
  }
  return chat;
}
