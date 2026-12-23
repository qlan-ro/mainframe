import type { ChatShareStatus } from '@qlan-ro/mainframe-types';
import type { createHttpClient } from './http';

export function createChatShareApi(http: Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request'>) {
  const route = (port: number, projectId: string, chatId: string) =>
    `${http.apiBase(port)}/api/projects/${encodeURIComponent(projectId)}/branch-sources/${encodeURIComponent(chatId)}`;
  return {
    /** Whether and how one chat is shared. The worker asks Cloud about that share only. */
    status: (port: number, projectId: string, chatId: string) =>
      http.request<ChatShareStatus>('GET', `${route(port, projectId, chatId)}/status`),
    /** The title teammates would see in their lists; null while the chat only has a placeholder. Fails for a chat that can't be shared. */
    title: (port: number, projectId: string, chatId: string) =>
      http.request<{ title: string | null }>('GET', `${route(port, projectId, chatId)}/title`),
  };
}
