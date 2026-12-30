import type { CatchUp, ControlRequest } from '@qlan-ro/mainframe-types';
import type { createHttpClient } from './http';
import type { ClientAbortSignal } from './http-port';

export interface ChatTextHit {
  id: string;
  role: 'user' | 'assistant';
  snippet: string;
}

export interface ChatTextAnswer {
  hits: ChatTextHit[];
  /** Chats that couldn't be read. */
  skipped: number;
}

/** What a chat says or asks, read without opening it. */
export function chatReading(http: Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request'>) {
  /** What the chat waits on the person for, or null. */
  const getPendingRequest = (port: number, chatId: string): Promise<ControlRequest | null> =>
    http.request<ControlRequest | null>('GET', `${http.apiBase(port)}/api/chats/${chatId}/pending-permission`);

  /** The latest place each of up to 24 chats says `query`, archived ones included. */
  const searchChatText = (
    port: number,
    ids: string[],
    query: string,
    signal?: ClientAbortSignal,
  ): Promise<ChatTextAnswer> =>
    http.request<ChatTextAnswer>('POST', `${http.apiBase(port)}/api/chats/search/text`, { ids, query }, signal);

  /** Where the chat stands, written by a small model from all of it. Null when nothing could be written. */
  const catchUp = (port: number, chatId: string): Promise<CatchUp | null> =>
    http.request<CatchUp | null>('POST', `${http.apiBase(port)}/api/chats/${chatId}/catch-up`);

  return { getPendingRequest, searchChatText, catchUp };
}
