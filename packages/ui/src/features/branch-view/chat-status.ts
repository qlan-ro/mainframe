import { useMemo } from 'react';
import type { ChatShareStatus } from '@qlan-ro/mainframe-types';
import { chatShare } from '@/lib/api/chat-share';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { createShelf } from '../projects/page/shelf';
import { useDaemonPort } from '../sessions/runtime/daemon-port-context';

const shelf = createShelf<ChatShareStatus>(10_000);

/** How one of the active worker's chats is shared, as that worker answers. Nothing until it has. */
export function useChatShareStatus(localId: string | undefined, chatId: string | undefined) {
  const port = useDaemonPort();
  const worker = getActiveDaemon().id;
  const sources = useMemo(
    () =>
      localId && chatId
        ? [{ key: JSON.stringify([worker, chatId]), load: () => chatShare.status(port, localId, chatId) }]
        : [],
    [port, worker, localId, chatId],
  );
  const { entries, reload } = shelf.useShelf(sources);
  return { status: entries[0]?.value, failed: entries[0]?.failed === true, reload };
}
