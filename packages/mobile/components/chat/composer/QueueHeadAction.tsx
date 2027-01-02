import { useState } from 'react';
import { Alert, Pressable } from 'react-native';
import type { embedQueueRows } from '@qlan-ro/mainframe-client-core/embed/bridge';
import { confirmQueuedMessage, resumeQueuedMessages, retryQueuedMessage, sendHeldQueueNow } from '../../../lib/api';
import { useFirstTap } from '../../../hooks/useFirstTap';
import { Text } from '../../ui/text';
import { TRAY_ROW_HEIGHT, useTrayTheme } from '../activity/ComposerTray';

export type QueueRow = ReturnType<typeof embedQueueRows.parse>[number];

/** Why Send now on a row held by background work is not an ordinary send. */
export const SEND_NOW_DETAIL = 'Send now may add it to the work still running.';

export const queueCount = (rows: QueueRow[]) => (rows.length === 1 ? 'Queued' : `${rows.length} queued`);

const RESUME = {
  label: 'Resume',
  testID: 'queue-resume',
  hint: 'Sends the queue once the agent is idle.',
  failed: 'Could not resume the queue',
  request: (chatId: string) => resumeQueuedMessages(chatId),
};
const SEND = { label: 'Send now', testID: 'queue-send-now', failed: 'Could not send the queued message' };

/** What gets the queue going again from its first message. */
function headAction({ messageId, content, delivery, pauseReason, heldByWork }: QueueRow) {
  // The worker takes no edit without text, so a picture alone can't go out again this way.
  if (delivery === 'rejected' && !content.trim()) return null;
  if (delivery === 'rejected')
    return {
      ...SEND,
      hint: 'Sends it again, then the messages behind it.',
      request: (chatId: string) => retryQueuedMessage(chatId, messageId, content),
    };
  if (delivery === 'unconfirmed')
    return {
      label: 'Mark as sent',
      testID: 'queue-mark-sent',
      hint: 'Takes it out of the queue, so the messages behind it go out.',
      failed: 'Could not mark the message as sent',
      request: (chatId: string) => confirmQueuedMessage(chatId, messageId),
    };
  if (delivery || !pauseReason) return null;
  if (!heldByWork) return RESUME;
  return { ...SEND, hint: SEND_NOW_DETAIL, request: (chatId: string) => sendHeldQueueNow(chatId, messageId) };
}

/** The queue head's own action, apart from any held batch. */
export function QueueHeadAction({ chatId, head }: { chatId: string; head: QueueRow }) {
  const t = useTrayTheme();
  const [pending, setPending] = useState(false);
  const firstTap = useFirstTap();
  const action = headAction(head);
  if (!action) return null;
  const run = () => {
    setPending(true);
    void action
      .request(chatId)
      .catch(() => Alert.alert(action.failed))
      .finally(() => setPending(false));
  };
  return (
    <Pressable
      testID={action.testID}
      accessibilityRole="button"
      accessibilityHint={action.hint}
      disabled={pending}
      onPress={firstTap(run)}
      style={{
        minHeight: TRAY_ROW_HEIGHT,
        paddingHorizontal: 8,
        justifyContent: 'center',
        opacity: pending ? 0.4 : 1,
      }}
    >
      <Text style={{ color: t.accentInk, fontSize: 15, fontWeight: '600' }}>{action.label}</Text>
    </Pressable>
  );
}
