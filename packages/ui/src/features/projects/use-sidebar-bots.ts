import { useMemo } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { useUnreadStore } from '@/store/unread-store';
import { useSharedFaces } from '../shared-bots';
import { useIsSelectionElsewhere, useOpening } from '../sessions/navigation-turn';
import { useColumnGuest, workerRowKey } from '../sessions/new-thread/column-guest';
import { unseenFailure, useReadMarks } from '../sessions/read-marks';
import { useOwnListReady, useSessionWorkerIds } from '../sessions/runtime/use-worker-index';
import { useWorkerSessions, type WorkerBot } from '../sessions/runtime/worker-sessions';
import type { SidebarProject } from '../sessions/sidebar/sidebar-projects';
import { finishArchive } from '../sessions/sidebar/undo-archive';
import { unreadSessions } from '../sessions/use-read-state';
import type { SessionItem } from '../sessions/view-model/chat-to-thread-custom';
import { useOpenBotThere } from './open-elsewhere';
import { useActiveWorkerId, workerLabel } from './placement/worker-client';
import { sidebarBots, type SidebarBot } from './sidebar-bots';

/** Which chat the person has open or on its way. */
function useIsOpen(active: string) {
  const chat = useAuiState((s) => s.threadListItem?.remoteId);
  const elsewhere = useIsSelectionElsewhere(chat);
  const guest = useColumnGuest()?.row;
  const opening = useOpening((s) => s.session);
  return useMemo(
    () => (workerId: string, chatId: string) =>
      (!elsewhere && workerId === active && chatId === chat) ||
      guest === workerRowKey(workerId, chatId) ||
      (opening?.workerId === workerId && opening.chatId === chatId),
    [active, chat, elsewhere, guest, opening],
  );
}

function useIsUnread(active: string) {
  const marks = useReadMarks();
  const unread = useUnreadStore((s) => s.unread);
  const ready = useOwnListReady();
  const workers = useWorkerSessions((s) => s.workers);
  return useMemo(() => {
    const elsewhere = new Map(
      Object.entries(workers).map(([id, { items }]) => [id, unreadSessions(marks, id, items)] as const),
    );
    return (workerId: string, item: SessionItem) =>
      unseenFailure(marks, item, workerId) ||
      !!(workerId === active && ready ? unread : elsewhere.get(workerId))?.has(item.id);
  }, [marks, unread, ready, workers, active]);
}

/** Read from what is kept of each worker, so the rows are there before any worker answers. */
export function useSidebarBots(projects: readonly SidebarProject[]): ReadonlyMap<string, readonly SidebarBot[]> {
  const active = useActiveWorkerId();
  const workers = useWorkerSessions((s) => s.workers);
  const order = useSessionWorkerIds();
  const isOpen = useIsOpen(active);
  const isUnread = useIsUnread(active);
  const openBot = useOpenBotThere();
  const shared = useSharedFaces();
  return useMemo(() => {
    const open = async (workerId: string, bot: WorkerBot) => {
      if (bot.chatId) await finishArchive(workerId, bot.chatId);
      await openBot(workerId, bot);
    };
    const bots = sidebarBots(projects, {
      workers,
      order,
      active,
      isOpen,
      isUnread,
      labelOf: workerLabel,
      open,
    });
    for (const [id, faces] of shared) bots.set(id, [...(bots.get(id) ?? []), ...faces]);
    return bots;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- what opens a bot is only called, never drawn
  }, [projects, workers, order, active, isOpen, isUnread, shared]);
}
