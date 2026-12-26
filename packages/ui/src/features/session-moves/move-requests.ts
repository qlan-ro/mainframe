/** The hand-offs an agent suggested in its chat, as the worker keeps them. */
import { useEffect, useState } from 'react';
import type { MoveRequest } from '@qlan-ro/mainframe-types';
import { sourceMoves } from './status';

const changes = new EventTarget();

async function decide(id: string, answer: Promise<MoveRequest>) {
  try {
    return await answer;
  } finally {
    changes.dispatchEvent(new Event(id));
  }
}

export const declineMoveRequest = (chatId: string, id: string) => decide(id, sourceMoves().declineRequest(chatId, id));

/** `moveId` is the move that carried the suggestion out, or the Cloud offer of a hand-off to a person. */
export const acceptMoveRequest = (chatId: string, id: string, moveId: string, moves = sourceMoves()) =>
  decide(id, moves.acceptRequest(chatId, id, moveId));

/** The request as the worker has it. Read again when a turn starts or ends, since a message withdraws it. */
export function useMoveRequest(chatId: string | undefined, id: string | undefined, running: boolean) {
  const [found, setFound] = useState<MoveRequest>();
  useEffect(() => {
    if (!chatId || !id) return;
    let current = true;
    const read = () =>
      void sourceMoves()
        .requests(chatId)
        .then(
          (all) => current && setFound(all.find((request) => request.id === id)),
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
