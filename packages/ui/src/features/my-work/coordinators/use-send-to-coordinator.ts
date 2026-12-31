import { useEffect, useRef } from 'react';
import { NO_PROJECT } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { ConsultRefused, type BotMentionProviderProps } from '@/features/chat/composer/bot-mentions';
import { failureMessage } from '@/features/chat/composer/use-submit-bot-mention';
import { sendFromElsewhere, type MessageFromElsewhere } from '@/features/chat/controller/send-from-elsewhere';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { mfToast } from '@/lib/toast';
import { createShelf } from '@/lib/unsent-shelf';
import { hasLocalBinding, projectAccess } from '../../cloud/workspace';
import { useCoordinatorConversation } from '../../projects/bot-directory';
import { recordAnchor } from '../../projects/consults/exchange-anchors';
import { lastMessageId } from '../../projects/consults/use-asking-session';
import type { HomeRef } from '../../projects/placement/consult-links';
import { WorkerUnavailable } from '../../projects/placement/worker-client';
import { chatControllerRegistry } from '../../sessions/runtime/chat-controller-registry';
import { useDaemonPort } from '../../sessions/runtime/daemon-port-context';
import { useThreadItems } from '../../sessions/runtime/use-thread-items';

/** Why a project linked to Mainframe Cloud can't receive a message right now. */
function cloudRefusal(projectId: string) {
  if (!hasLocalBinding(projectId)) return null;
  const access = projectAccess(projectId);
  if (access === undefined) return 'Wait for Mainframe Cloud to check project access, then try again.';
  return access ? null : 'You no longer have access to this project. Nothing was sent.';
}

interface Attempt {
  key: string;
  content: string;
  running?: Promise<void>;
}

/** What each Home last tried to send. It outlives Home's page, so a message keeps its key and never goes out twice. */
const attempts = createShelf<Attempt>();

function sendOnce({ workerId, chatId }: HomeRef, content: string, send: (key: string) => Promise<void>): Promise<void> {
  const last = attempts.peek(workerId, chatId);
  const attempt: Attempt = last?.content === content ? last : { key: crypto.randomUUID(), content };
  attempts.keep(workerId, chatId, attempt);
  attempt.running ??= send(attempt.key)
    .then(() => void (attempts.peek(workerId, chatId) === attempt && attempts.take(workerId, chatId)))
    .finally(() => (attempt.running = undefined));
  return attempt.running;
}

function forgetFailed({ workerId, chatId }: HomeRef) {
  if (!attempts.peek(workerId, chatId)?.running) attempts.take(workerId, chatId);
}

/** Home shows why a message failed. Once the person left it, a toast does. */
function useToastOnceGone() {
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => void (gone.current = true);
  }, []);
  return (error: unknown) => {
    if (gone.current) mfToast.error('Your message wasn’t sent', { description: failureMessage(error) });
    throw error;
  };
}

/** Sends what Home's box holds to a project's coordinator, and marks in Home where it went. */
export function useSendToCoordinator(
  conversation: string,
  nameOf: (projectId: string) => string,
): Pick<BotMentionProviderProps, 'onConsult' | 'onEmptied'> {
  const port = useDaemonPort();
  const worker = getActiveDaemon();
  const home = { workerId: worker.id, projectId: NO_PROJECT, chatId: conversation };
  const conversationOf = useCoordinatorConversation();
  const threads = useThreadItems();
  const failed = useToastOnceGone();

  async function send(projectId: string, message: Omit<MessageFromElsewhere, 'key'>) {
    if (worker !== getActiveDaemon()) throw new ConsultRefused('The worker changed. Reopen Home. Nothing was sent.');
    const refusal = cloudRefusal(projectId);
    if (refusal) throw new ConsultRefused(refusal);
    const chatId = await conversationOf(projectId).catch((error: unknown) => {
      throw error instanceof WorkerUnavailable ? new ConsultRefused(error.message) : error;
    });
    if (!chatId) throw new ConsultRefused('This coordinator is unavailable. Nothing was sent.');
    await sendOnce(home, JSON.stringify([chatId, message]), async (key) => {
      const after = lastMessageId(chatControllerRegistry.get(conversation)?.getState().messages);
      const unreadAt = threads.find((item) => (item.remoteId ?? item.id) === chatId)?.custom?.unreadAt;
      await sendFromElsewhere(chatId, port, { ...message, key });
      const to = { chatId, name: nameOf(projectId), ...(typeof unreadAt === 'string' && { unreadAt }) };
      recordAnchor(home, key, after, to);
    });
  }
  return {
    onConsult: (projectId, text, _draft, file, attachments) =>
      send(projectId, { text, file, attachments }).catch(failed),
    onEmptied: () => forgetFailed(home),
  };
}
