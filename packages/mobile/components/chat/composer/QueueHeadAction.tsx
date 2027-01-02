import { useState } from 'react';
import { Alert, Pressable, View } from 'react-native';
import { Clock, Pause } from 'lucide-react-native';
import type { embedQueueRows } from '@qlan-ro/mainframe-client-core/embed/bridge';
import { confirmQueuedMessage, resumeQueuedMessages, retryQueuedMessage, sendHeldQueueNow } from '../../../lib/api';
import { Text } from '../../ui/text';
import { TRAY_ICON, TRAY_INSET, TRAY_ROW_HEIGHT, useTrayTheme } from '../activity/ComposerTray';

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
      onPress={run}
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

/** Under a held batch, the daemon's queue keeps its own count, pause state and action. */
export function QueueLine({ chatId, rows }: { chatId: string; rows: QueueRow[] }) {
  const t = useTrayTheme();
  const head = rows[0];
  if (!head) return null;
  const Icon = head.pauseReason ? Pause : Clock;
  const label = `${queueCount(rows)}${head.pauseReason ? ' · Paused' : ''}`;
  return (
    <View testID="chat-queue-line" className="flex-row items-center" style={{ minHeight: TRAY_ROW_HEIGHT }}>
      <View className="min-w-0 flex-1 flex-row items-center gap-2" style={{ paddingLeft: TRAY_INSET }}>
        <Icon size={TRAY_ICON} color={head.pauseReason ? t.amber : t.text3} />
        <Text style={{ flex: 1, color: t.text2, fontSize: 15, fontWeight: '600' }}>{label}</Text>
      </View>
      <QueueHeadAction chatId={chatId} head={head} />
    </View>
  );
}
