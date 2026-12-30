import { useEffect } from 'react';
import { isPaired } from './open-placed';
import { pinConversation, usePlacement, type Origin, type Placed } from './placement-store';
import { conversationStarted, workerApi } from './worker-client';

async function started(placed: Placed): Promise<boolean> {
  try {
    return conversationStarted(await (await workerApi(placed.workerId)).chat(placed.chatId));
  } catch {
    return false;
  }
}

/**
 * Where a coordinator or the assistant stays once its conversation has a
 * message. Until then the setting can change; an unreachable worker leaves it
 * open, and opening still refuses to start elsewhere while it is unverified.
 */
export function useStartedLock(slot: string, origin: Origin, homeChatId?: string | null): Placed | undefined {
  const pin = usePlacement((p) => p.pins[slot]);
  const opened = usePlacement((p) => p.opened[slot]);
  const { workerId, projectId } = origin;
  useEffect(() => {
    if (pin) return;
    const candidates: Placed[] = [];
    if (opened && opened.workerId !== workerId && isPaired(opened.workerId)) candidates.push(opened);
    if (homeChatId) candidates.push({ workerId, projectId, chatId: homeChatId });
    let live = true;
    void (async () => {
      for (const placed of candidates) {
        if (!(await started(placed))) continue;
        if (live && !usePlacement.getState().pins[slot]) pinConversation(slot, placed);
        return;
      }
    })();
    return () => {
      live = false;
    };
  }, [pin, opened, slot, workerId, projectId, homeChatId]);
  return pin;
}
