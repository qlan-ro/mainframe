import type { TurnContext } from '@qlan-ro/mainframe-types';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { isWorkspace } from '@/lib/daemon/workspace';
import { confirmWorkspaceGrant } from '@/features/project-workers/workspace-access';
import { isSharedConversation } from '@/features/projects/bot-listings';
import { getTurnContext } from '@/features/projects/turn-context';
import { ReferenceNotSent } from './reference-not-sent';

type Target = Parameters<typeof getTurnContext>[1];

/**
 * Before a referenced file leaves this Mac: the destination is still the worker it was chosen for,
 * and on a project worker Cloud still grants this member that workspace.
 */
export async function checkReferenceDestination(workerId = getActiveDaemon().id): Promise<void> {
  const worker = getActiveDaemon();
  if (worker.kind !== 'remote') throw new ReferenceNotSent('On this Mac, attach the file instead of referencing it.');
  if (worker.id !== workerId) throw new ReferenceNotSent('The worker changed. Choose the file again.');
  if (isWorkspace(worker.id)) {
    try {
      await confirmWorkspaceGrant(worker.id);
    } catch (error) {
      throw new ReferenceNotSent((error as Error).message);
    }
  }
  if (getActiveDaemon() !== worker) throw new ReferenceNotSent('The worker changed. Choose the file again.');
}

/** A turn's private context, with the note that it was spoken, or the file referenced for it once its destination checks out. */
export async function sendContext(
  chatId: string,
  chat: Target | undefined,
  sent: Pick<TurnContext, 'fileReference' | 'spoken'> = {},
): Promise<TurnContext | undefined> {
  const { fileReference, spoken } = sent;
  if (spoken) return { ...(await getTurnContext(chatId, chat)), spoken };
  if (!fileReference) return getTurnContext(chatId, chat);
  if (isSharedConversation(chatId))
    throw new ReferenceNotSent('Teammates can read this conversation. Remove the file reference.');
  await checkReferenceDestination();
  return { ...(await getTurnContext(chatId, chat)), fileReference };
}
