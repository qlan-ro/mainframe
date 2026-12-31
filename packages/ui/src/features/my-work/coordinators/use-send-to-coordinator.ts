import { useRef } from 'react';
import type { FileReference } from '@qlan-ro/mainframe-types';
import { MY_WORK } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { ConsultRefused, type BotMentionProviderProps } from '@/features/chat/composer/bot-mentions';
import { sendFromElsewhere } from '@/features/chat/controller/send-from-elsewhere';
import type { UploadAttachmentItem } from '@/lib/api/attachments';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { hasLocalBinding, projectAccess } from '../../cloud/workspace';
import { useCoordinatorConversation } from '../../projects/bot-directory';
import { recordAnchor } from '../../projects/consults/exchange-anchors';
import { lastMessageId } from '../../projects/consults/use-asking-session';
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

interface Outgoing {
  text: string;
  file?: FileReference;
  attachments?: UploadAttachmentItem[];
}

/** One key for every try of the same message. */
function useSendKey() {
  const pending = useRef<{ key: string; content: string } | null>(null);
  return {
    of(chatId: string, message: Outgoing) {
      const content = JSON.stringify([chatId, message]);
      if (pending.current?.content !== content) pending.current = { key: crypto.randomUUID(), content };
      return pending.current.key;
    },
    done: () => void (pending.current = null),
  };
}

/** Sends what Home's box holds to a project's coordinator, and marks in Home where it went. */
export function useSendToCoordinator(
  conversation: string,
  nameOf: (projectId: string) => string,
): BotMentionProviderProps['onConsult'] {
  const port = useDaemonPort();
  const worker = getActiveDaemon();
  const conversationOf = useCoordinatorConversation();
  const threads = useThreadItems();
  const sendKey = useSendKey();
  return async (projectId, text, _draft, file, attachments) => {
    if (worker !== getActiveDaemon()) throw new ConsultRefused('The worker changed. Reopen Home. Nothing was sent.');
    const refusal = cloudRefusal(projectId);
    if (refusal) throw new ConsultRefused(refusal);
    const chatId = await conversationOf(projectId).catch((error: unknown) => {
      throw error instanceof WorkerUnavailable ? new ConsultRefused(error.message) : error;
    });
    if (!chatId) throw new ConsultRefused('This coordinator is unavailable. Nothing was sent.');
    const message = { text, file, attachments };
    const key = sendKey.of(chatId, message);
    const after = lastMessageId(chatControllerRegistry.get(conversation)?.getState().messages);
    const unreadAt = threads.find((item) => (item.remoteId ?? item.id) === chatId)?.custom?.unreadAt;
    await sendFromElsewhere(chatId, port, { ...message, key });
    sendKey.done();
    const home = { workerId: worker.id, projectId: MY_WORK, chatId: conversation };
    const to = { chatId, name: nameOf(projectId), ...(typeof unreadAt === 'string' && { unreadAt }) };
    recordAnchor(home, key, after, to);
  };
}
