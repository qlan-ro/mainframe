/**
 * Session-context REST wrappers — GET /api/chats/:id/context and
 * GET /api/chats/:id/context-breakdown.
 */
import type { ContextBreakdown, SessionContext } from '@qlan-ro/mainframe-types';
import { apiBase, request } from './http';

export const getSessionContext = (port: number, chatId: string): Promise<SessionContext> =>
  request<SessionContext>('GET', `${apiBase(port)}/api/chats/${encodeURIComponent(chatId)}/context`);

export const getContextBreakdown = (port: number, chatId: string): Promise<ContextBreakdown | null> =>
  request<ContextBreakdown | null>('GET', `${apiBase(port)}/api/chats/${encodeURIComponent(chatId)}/context-breakdown`);
