/**
 * Session-context REST wrappers — GET /api/chats/:id/context and
 * GET /api/chats/:id/context-breakdown.
 */
import type { ContextBreakdown, SessionContext } from '@qlan-ro/mainframe-types';
import type { createHttpClient } from './http';

export function createContextApi(http: Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request'>) {
  const getSessionContext = (port: number, chatId: string): Promise<SessionContext> =>
    http.request<SessionContext>('GET', `${http.apiBase(port)}/api/chats/${encodeURIComponent(chatId)}/context`);

  const getContextBreakdown = (port: number, chatId: string): Promise<ContextBreakdown | null> =>
    http.request<ContextBreakdown | null>(
      'GET',
      `${http.apiBase(port)}/api/chats/${encodeURIComponent(chatId)}/context-breakdown`,
    );

  return { getSessionContext, getContextBreakdown };
}
