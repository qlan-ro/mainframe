import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { mfToast } from '@/lib/toast';
import { chatControllerRegistry } from '@/features/sessions/runtime/chat-controller-registry';
import { isSharedConversation } from '@/features/projects/bot-listings';
import { useFileReferences, type ChosenFile } from './file-reference-store';

/** Why the chosen file cannot go with this send: it never waits in a queue or follows another worker. */
export function referenceRefusal(threadId: string, chosen: ChosenFile): string | undefined {
  if (getActiveDaemon().id !== chosen.workerId) {
    useFileReferences.getState().clear(threadId, chosen);
    return 'The worker changed. Choose the file again.';
  }
  if (isSharedConversation(threadId)) return 'Teammates can read this conversation. Remove the file reference.';
  if (chatControllerRegistry.get(threadId)?.getState().runState.type === 'running')
    return 'Wait for the reply to finish, then send the file reference.';
  return undefined;
}

/** Keeps the draft and says why, when the chosen file cannot go with this send. */
export function refuseReference(threadId: string, chosen: ChosenFile | undefined): boolean {
  const reason = chosen && referenceRefusal(threadId, chosen);
  if (reason) mfToast.error('Not sent', { description: reason });
  return !!reason;
}
