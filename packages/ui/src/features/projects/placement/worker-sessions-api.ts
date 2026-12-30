/** One worker's session list and the changes a sidebar row makes, sent to that worker whichever one is active. */
import { createChatsApi } from '@qlan-ro/mainframe-client-core/api/chats';
import { createTagsApi, type TagPatch } from '@qlan-ro/mainframe-client-core/api/tags';
import type { createHttpClient } from '@qlan-ro/mainframe-client-core/api/http';
import { acpSocketUrl } from '@qlan-ro/mainframe-client-core';
import type { IdleArchiveRequest, TagColor } from '@qlan-ro/mainframe-types';
import { browserQuery } from '@/lib/api/browser-query';
import { AcpFacadeClient } from '@/lib/daemon/acp-client';

interface Endpoint {
  baseUrl: string;
  token: string | null;
}

/** A title is only stored over ACP, so a rename holds a connection for as long as it takes. */
async function setTitle({ baseUrl, token }: Endpoint, adapterId: string, chatId: string, title: string) {
  const client = new AcpFacadeClient(adapterId, { url: () => acpSocketUrl(baseUrl, adapterId, token) });
  try {
    await client.ensureConnected();
    return await client.setSessionTitle(chatId, title);
  } finally {
    client.disconnect();
  }
}

export function workerSessionsApi(
  http: ReturnType<typeof createHttpClient>,
  archiving: typeof http,
  endpoint: Endpoint,
  call: <T>(request: Promise<T>) => Promise<T>,
) {
  const chats = createChatsApi(http, browserQuery, (url) => new URL(url).toString());
  const tags = createTagsApi(http);
  return {
    history: (signal?: AbortSignal) => call(chats.listChats(0, { includeTemporary: true }, signal)),
    searchText: (ids: string[], query: string, signal?: AbortSignal) =>
      call(
        http.request<{
          hits: { id: string; snippet: string; role: 'user' | 'assistant' }[];
          skipped: number;
          elapsedMs: number;
        }>('POST', http.apiBase() + '/api/chats/search/text', { ids, query }, signal),
      ),
    rename: (chatId: string, adapterId: string, title: string) => setTitle(endpoint, adapterId, chatId, title),
    pin: (chatId: string, pinned: boolean) => call(chats.pinChat(0, chatId, pinned)),
    archive: (chatId: string, deleteWorktree: boolean, changedCopies?: string[]) =>
      call(createChatsApi(archiving, browserQuery, (url) => url).archiveChat(0, chatId, deleteWorktree, changedCopies)),
    archiveIdle: (chatId: string, seen: IdleArchiveRequest) => call(chats.archiveIdleChat(0, chatId, seen)),
    discard: (chatId: string) => call(chats.discardChat(0, chatId)),
    setTags: (chatId: string, names: string[]) => call(tags.setChatTags(0, chatId, names)),
    tags: {
      list: () => call(tags.listTags(0)),
      create: (name: string, color?: TagColor) => call(tags.createTag(0, name, color)),
      update: (name: string, patch: TagPatch) => call(tags.updateTag(0, name, patch)),
      remove: (name: string) => call(tags.deleteTag(0, name)),
    },
    /** The sessions list: the latest ones, and `keep` however old they are. */
    list: (recent: number, keep: string[]) => call(chats.listChats(0, { includeTemporary: true, recent, keep })),
  };
}

export type WorkerSessionsApi = ReturnType<typeof workerSessionsApi>;
