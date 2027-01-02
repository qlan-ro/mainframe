import { useMemo } from 'react';
import type { ChatShareStatus } from '@qlan-ro/mainframe-types';
import { chatShare } from '@/lib/api/chat-share';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { createShelf } from '../projects/page/shelf';
import { useDaemonPort } from '../sessions/runtime/daemon-port-context';

const shelf = createShelf<ChatShareStatus>(10_000);
const titles = createShelf<{ title: string | null }>();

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
  return { entry: entries[0], status: entries[0]?.value, failed: entries[0]?.failed === true, reload };
}

/** What teammates would see an unshared chat called in their lists: null for a placeholder, undefined until known. */
export function useListedTitle(localId: string, chatId: string | undefined) {
  const port = useDaemonPort();
  const worker = getActiveDaemon().id;
  const sources = useMemo(
    () =>
      chatId ? [{ key: JSON.stringify([worker, chatId]), load: () => chatShare.title(port, localId, chatId) }] : [],
    [port, worker, localId, chatId],
  );
  return titles.useShelf(sources).entries[0]?.value?.title;
}
