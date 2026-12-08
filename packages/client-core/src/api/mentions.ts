import type { createHttpClient } from './http';

export function createMentionsApi(http: Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request'>) {
  return {
    addMention: (chatId: string, kind: 'file' | 'agent', name: string, path?: string) =>
      http.request('POST', `${http.apiBase()}/api/chats/${chatId}/mentions`, { kind, name, path }),
  };
}
