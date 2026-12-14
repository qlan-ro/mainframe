/** Pin or unpin a chat, then refresh the list; a failed save and a failed refresh get different notices. */
import { pinChat } from '@/lib/api/chats';
import { mfToast } from '@/lib/toast';
import { useSessionListLoadState } from '../runtime/list-load-state';

interface PinChatAction {
  port: number;
  chatId: string;
  pinned: boolean;
  /** The thread list's reload: it resolves even when the list request fails. */
  reload: () => Promise<unknown>;
}

const noticeId = (chatId: string) => `pin-chat-${chatId}`;

async function refreshAfterSave(action: PinChatAction): Promise<void> {
  const refreshed = await action.reload().then(
    () => !useSessionListLoadState.getState().failed,
    () => false,
  );
  if (refreshed) {
    mfToast.dismissIfActive(noticeId(action.chatId));
    return;
  }
  mfToast.warning(action.pinned ? 'Chat pinned' : 'Chat unpinned', {
    id: noticeId(action.chatId),
    description: 'The chat list didn’t refresh, so the chat may still show in its old group.',
    action: { label: 'Refresh', onClick: () => void refreshAfterSave(action) },
  });
}

export async function setChatPinned(action: PinChatAction): Promise<void> {
  try {
    await pinChat(action.port, action.chatId, action.pinned);
  } catch (error: unknown) {
    console.warn('[SessionRow] pinChat failed', error);
    mfToast.error(action.pinned ? 'Couldn’t pin the chat' : 'Couldn’t unpin the chat', {
      id: noticeId(action.chatId),
      description: 'The change wasn’t saved. Check that Mainframe is connected, then try again.',
      action: { label: 'Try again', onClick: () => void setChatPinned(action) },
    });
    return;
  }
  await refreshAfterSave(action);
}
