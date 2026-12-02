import type { Chat, DaemonTarget } from '@qlan-ro/mainframe-types';
import { apiBase, readFromTarget, request } from './http';

interface ChatListQuery {
  project?: string;
  tags?: string[];
  synthetic?: string[];
  includeTemporary?: boolean;
}

export function listChats(port: number, query?: ChatListQuery): Promise<Chat[]> {
  return request('GET', `${apiBase(port)}${chatListPath(query)}`);
}

export function listChatsFrom(target: DaemonTarget, signal: AbortSignal, query?: ChatListQuery): Promise<Chat[]> {
  return readFromTarget(target, chatListPath(query), signal);
}

function chatListPath(query?: ChatListQuery): string {
  const params = new URLSearchParams();
  if (query?.project !== undefined) params.set('project', query.project);
  if (query?.tags?.length) params.set('tags', query.tags.join(','));
  if (query?.synthetic?.length) params.set('synthetic', query.synthetic.join(','));
  if (query?.includeTemporary) params.set('includeTemporary', 'true');
  return params.size ? `/api/chats?${params}` : '/api/chats';
}
