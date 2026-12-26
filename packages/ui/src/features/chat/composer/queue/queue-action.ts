import type { QueuedMessageRef } from '@qlan-ro/mainframe-types';
import { mfToast } from '@/lib/toast';
import type { ChatRuntimeExtras } from '../../runtime/chat-extras';
import { sendErrorMessage, sendRefusal } from '../../controller/describe-send-error';

export const report = (what: string) => (error: unknown) => {
  console.warn(`[queue] ${what} failed`, { error });
  mfToast.error(`Could not ${what} the queued message`, {
    description: sendRefusal(error) ?? sendErrorMessage(error),
  });
};

export function queueAction(row: QueuedMessageRef, extras: ChatRuntimeExtras, canResume: boolean) {
  const { messageId, content, delivery } = row;
  if (delivery === 'rejected') {
    return {
      label: 'Send now',
      testId: 'chat-queued-retry',
      onClick: () => void extras.editQueued(messageId, content).catch(report('retry')),
    };
  }
  if (delivery || !canResume) return;
  if (row.heldByWork) {
    return {
      label: 'Send now',
      testId: 'chat-queue-send-now',
      onClick: () => void extras.sendQueueNow(messageId).catch(report('send')),
    };
  }
  return {
    label: 'Resume',
    testId: 'chat-queue-resume',
    onClick: () => void extras.resumeQueue().catch(report('resume')),
  };
}
