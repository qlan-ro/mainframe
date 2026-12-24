import { RotateCcwIcon } from 'lucide-react';
import type { QueuedMessageRef } from '@qlan-ro/mainframe-types';
import { mfToast } from '@/lib/toast';
import type { ChatRuntimeExtras } from '../../runtime/chat-extras';
import { sendErrorMessage, sendRefusal } from '../../controller/describe-send-error';
import type { DraftComposer } from '../unsent/restore-draft';
import { copyQueuedToComposer } from './copy-queued-to-composer';

export const report = (what: string) => (error: unknown) => {
  console.warn(`[queue] ${what} failed`, { error });
  mfToast.error(`Could not ${what} the queued message`, {
    description: sendRefusal(error) ?? sendErrorMessage(error),
  });
};

export function queueAction(
  row: QueuedMessageRef,
  extras: ChatRuntimeExtras,
  composer: DraftComposer,
  canResume: boolean,
) {
  const { messageId, content, attachmentIds, delivery, chatId } = row;
  if (delivery === 'unconfirmed' || delivery === 'context-lost') {
    return {
      label: 'Copy to composer',
      testId: 'chat-queued-copy',
      onClick: () => {
        void copyQueuedToComposer(composer, extras.port, chatId, content, attachmentIds, delivery).catch(
          report('copy to composer'),
        );
      },
    };
  }
  if (delivery === 'rejected') {
    return {
      label: 'Retry',
      testId: 'chat-queued-retry',
      icon: <RotateCcwIcon data-icon="inline-start" />,
      onClick: () => void extras.editQueued(messageId, content).catch(report('retry')),
    };
  }
  if (!canResume) return;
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
