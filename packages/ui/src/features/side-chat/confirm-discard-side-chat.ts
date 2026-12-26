import { requestConfirm } from '@/lib/confirm-bridge';

export const confirmDiscardSideChat = (): Promise<boolean> =>
  requestConfirm({
    title: 'Discard this side chat?',
    body: 'Its messages are deleted. Closing the tab instead keeps them.',
    confirmLabel: 'Discard',
    destructive: true,
    testid: 'side-chat-discard-dialog',
  });
