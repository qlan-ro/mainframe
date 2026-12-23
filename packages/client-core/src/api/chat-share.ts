import type { ChatShareStatus } from '@qlan-ro/mainframe-types';
import type { createHttpClient } from './http';

export function createChatShareApi(http: Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request'>) {
  return {
    /** Whether and how one chat is shared. The worker asks Cloud about that share only. */
    status: (port: number, projectId: string, chatId: string) =>
      http.request<ChatShareStatus>(
        'GET',
        `${http.apiBase(port)}/api/projects/${encodeURIComponent(projectId)}/branch-sources/${encodeURIComponent(chatId)}/status`,
      ),
  };
}
