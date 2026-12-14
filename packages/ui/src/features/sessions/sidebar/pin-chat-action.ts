/** Pin or unpin a chat, then refresh the list; a failed save and a failed refresh get different notices. */
import { pinChat } from '@/lib/api/chats';
import { mfToast, type MfToastAction } from '@/lib/toast';
import { latestListOutcome, sessionListEpoch } from '../runtime/list-load-state';

interface PinChatAction {
  port: number;
  chatId: string;
  pinned: boolean;
  /** The thread list's reload: it resolves even when the list request fails. */
  reload: () => Promise<unknown>;
}

const noticeId = (chatId: string) => `pin-chat-${chatId}`;

/** Acts only while the notice's daemon is still connected; the toast stays up until the outcome replaces or clears it. */
function retry(label: string, epoch: number, chatId: string, run: () => Promise<void>): MfToastAction {
  return {
    label,
    keepOpen: true,
    onClick: () => (sessionListEpoch() === epoch ? void run() : mfToast.dismiss(noticeId(chatId))),
  };
}

async function refreshAfterSave(action: PinChatAction, epoch: number): Promise<void> {
  const outcome = await action.reload().then(
    () => latestListOutcome(epoch),
    () => 'failed' as const,
  );
  if (outcome !== 'failed') {
    mfToast.dismissIfActive(noticeId(action.chatId));
    return;
  }
  mfToast.warning(action.pinned ? 'Chat pinned' : 'Chat unpinned', {
    id: noticeId(action.chatId),
    description: 'The chat list didn’t refresh, so the chat may still show in its old group.',
    action: retry('Refresh', epoch, action.chatId, () => refreshAfterSave(action, epoch)),
  });
}

async function savePin(action: PinChatAction, epoch: number): Promise<void> {
  try {
    await pinChat(action.port, action.chatId, action.pinned);
  } catch (error: unknown) {
    console.warn('[SessionRow] pinChat failed', error);
    mfToast.error(action.pinned ? 'Couldn’t pin the chat' : 'Couldn’t unpin the chat', {
      id: noticeId(action.chatId),
      description: 'The change wasn’t saved. Check that Mainframe is connected, then try again.',
      action: retry('Try again', epoch, action.chatId, () => savePin(action, epoch)),
    });
    return;
  }
  await refreshAfterSave(action, epoch);
}

export function setChatPinned(action: PinChatAction): Promise<void> {
  return savePin(action, sessionListEpoch());
}
