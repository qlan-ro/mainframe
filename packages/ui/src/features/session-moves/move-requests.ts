/**
 * ASSUMED CONTRACT (worker package C1): an agent's request to continue its chat
 * elsewhere. The type is `MoveRequest` in packages/types; the routes don't exist yet.
 *
 *   GET  /api/chats/{chat}/move-requests/{id} -> MoveRequest
 *   POST /api/chats/{chat}/move-requests/{id} { status: 'accepted' | 'declined' } -> MoveRequest
 *     409 once it is decided. A new message in the chat sets `withdrawn`.
 */
import { useEffect, useState } from 'react';
import type { MoveRequest } from '@qlan-ro/mainframe-types';
import { apiBase, request } from '@/lib/api/http';

const url = (chatId: string, id: string) =>
  `${apiBase()}/api/chats/${encodeURIComponent(chatId)}/move-requests/${encodeURIComponent(id)}`;

const changes = new EventTarget();

export const readMoveRequest = (chatId: string, id: string) => request<MoveRequest>('GET', url(chatId, id));

export async function decideMoveRequest(chatId: string, id: string, status: 'accepted' | 'declined') {
  try {
    return await request<MoveRequest>('POST', url(chatId, id), { status });
  } finally {
    changes.dispatchEvent(new Event(id));
  }
}

/** The request as the worker has it. Read again when a turn starts or ends, since a message withdraws it. */
export function useMoveRequest(chatId: string | undefined, id: string | undefined, running: boolean) {
  const [found, setFound] = useState<MoveRequest>();
  useEffect(() => {
    if (!chatId || !id) return;
    let current = true;
    const read = () =>
      void readMoveRequest(chatId, id).then(
        (next) => current && setFound(next),
        () => current && setFound(undefined),
      );
    read();
    changes.addEventListener(id, read);
    return () => {
      current = false;
      changes.removeEventListener(id, read);
    };
  }, [chatId, id, running]);
  return found?.id === id ? found : undefined;
}
