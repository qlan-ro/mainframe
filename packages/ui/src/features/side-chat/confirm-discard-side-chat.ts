import { requestConfirm } from '@/lib/confirm-bridge';

/** The question stays open until the side chat is gone, or says why it isn't. */
export const askDiscardSideChat = (discard: () => Promise<unknown>): Promise<boolean> =>
  requestConfirm({
    title: 'Discard this side chat?',
    body: 'Its messages are deleted. Closing the tab instead keeps them.',
    confirmLabel: 'Discard side chat',
    pendingLabel: 'Discarding…',
    action: discard,
    destructive: true,
    testid: 'side-chat-discard-dialog',
  });
