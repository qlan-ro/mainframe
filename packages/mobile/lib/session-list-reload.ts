import type { DaemonEvent } from '@qlan-ro/mainframe-types';
import { useChatsStore } from '../store/chats';
import { useServersStore } from '../store/servers';
import { getChats } from './api';

const listEvents = new Set<DaemonEvent['type']>([
  'chat.created',
  'chat.updated',
  'chat.ended',
  'chat.prDetected',
  'delegated_task.updated',
  'background_task.started',
  'background_task.updated',
  'background_task.ended',
]);

export function createSessionListReload() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let queued = false;
  let disposed = false;

  async function reload() {
    const server = useServersStore.getState().activeId;
    queued = false;
    const window = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, 200);
    });
    try {
      const chats = await getChats();
      if (!disposed && useServersStore.getState().activeId === server) {
        useChatsStore.getState().setChats(chats);
      }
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
      if (!listEvents.has(event.type)) return;
      if (timer === undefined) void reload();
      else queued = true;
    },
    dispose() {
      disposed = true;
    },
  };
}
