import { workerInSentence } from '@/lib/daemon/local-target';
import { useCallback } from 'react';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { openSessionOn } from '@/lib/session-nav';
import { useSwitchToWorker } from '../daemon/use-switch-to-worker';
import { inProject, type SwitchToWorker } from '../projects/placement/open-placed';
import { WorkerUnavailable, workerApi, workerLabel } from '../projects/placement/worker-client';
import { endOpening, takeTurn, type SessionRef } from './navigation-turn';

export type { SessionRef } from './navigation-turn';

/** Opens a session where it lives, after that worker confirms it is in the project. Stops once `isCurrent` is false. */
export async function openSession(
  { workerId, projectId, chatId }: SessionRef,
  switchToWorker: SwitchToWorker,
  isCurrent: () => boolean,
) {
  const chat = await (await workerApi(workerId)).chat(chatId);
  if (chat.id !== chatId || !inProject(chat, projectId))
    throw new Error(`${workerLabel(workerId)} didn’t confirm this conversation. Nothing was opened.`);
  if (!isCurrent()) return;
  if (getActiveDaemon().id !== workerId) await switchToWorker(workerId, isCurrent);
  if (!isCurrent()) return;
  if (getActiveDaemon().id !== workerId)
    throw new WorkerUnavailable(`Couldn’t switch to ${workerInSentence(workerLabel(workerId))}.`);
  void openSessionOn(workerId, chatId, isCurrent);
}

/** Rejects with a message to show when the session can't be opened, unless the person has picked something else since. */
export function useOpenSession() {
  const switchToWorker = useSwitchToWorker();
  return useCallback(
    async (session: SessionRef) => {
      const isCurrent = takeTurn(session);
      try {
        await openSession(session, switchToWorker, isCurrent);
      } catch (error) {
        if (!isCurrent()) return;
        endOpening();
        throw error;
      }
    },
    [switchToWorker],
  );
}
