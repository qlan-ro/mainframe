import type { AssistantHandoff, HandoffRequest } from '@qlan-ro/mainframe-types';
import type { createHttpClient } from './http';

export function createAssistantHandoffsApi(http: Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request'>) {
  const route = (port: number) => `${http.apiBase(port)}/api/my-work/handoffs`;
  return {
    list: (port: number, homeChatId: string) =>
      http.request<AssistantHandoff[]>('GET', `${route(port)}?homeChatId=${encodeURIComponent(homeChatId)}`),
    send: (port: number, input: HandoffRequest) => http.request<{ chatId: string }>('POST', route(port), input),
  };
}
