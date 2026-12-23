import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { openSessionOn } from '@/lib/session-nav';
import { useSwitchToWorker } from '../projects/bot-directory';
import type { SwitchToWorker } from '../projects/placement/open-placed';
import { WorkerUnavailable, workerApi, workerLabel } from '../projects/placement/worker-client';

/** A chat on any of this person's workers. */
export interface SessionRef {
  workerId: string;
  projectId: string;
  chatId: string;
}

/** Opens a session where it lives, after that worker confirms it is in the project. */
export async function openSession({ workerId, projectId, chatId }: SessionRef, switchToWorker: SwitchToWorker) {
  const chat = await (await workerApi(workerId)).chat(chatId);
  if (chat.id !== chatId || chat.projectId !== projectId)
    throw new Error(`${workerLabel(workerId)} didn’t confirm this conversation. Nothing was opened.`);
  if (getActiveDaemon().id !== workerId) await switchToWorker(workerId);
  if (getActiveDaemon().id !== workerId) throw new WorkerUnavailable(`Couldn’t switch to ${workerLabel(workerId)}.`);
  openSessionOn(workerId, chatId);
}

/** Rejects with a message to show when the session can't be opened. */
export function useOpenSession() {
  const switchToWorker = useSwitchToWorker();
  return (session: SessionRef) => openSession(session, switchToWorker);
}
