import { sessionListNeedsReload } from '@qlan-ro/mainframe-client-core/side-band/session-events';
import type { DaemonEvent } from '@qlan-ro/mainframe-types';
import { useChatsStore } from '../store/chats';
import { refreshChatWindow } from './chat-window';

export function createSessionListReload() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let queued = false;
  let disposed = false;

  async function reload() {
    queued = false;
    const window = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, 200);
    });
    try {
      await refreshChatWindow(() => !disposed);
    } catch {
      // Keep the last list while the daemon is unreachable.
    } finally {
      await window;
      timer = undefined;
      if (queued && !disposed) void reload();
    }
  }

  return {
    onEvent(event: DaemonEvent) {
      if (
        event.type === 'chat.updated' &&
        (event.chat.automationRunId ||
          event.chat.delegation ||
          useChatsStore.getState().chats.some((c) => c.id === event.chat.id))
      )
        return;
      if (!sessionListNeedsReload(event)) return;
      if (timer === undefined) void reload();
      else queued = true;
    },
    dispose() {
      disposed = true;
    },
  };
}
