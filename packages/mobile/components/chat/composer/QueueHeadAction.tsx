import { useState } from 'react';
import { Alert, Pressable, View } from 'react-native';
import { Clock, Pause } from 'lucide-react-native';
import type { embedQueueRows } from '@qlan-ro/mainframe-client-core/embed/bridge';
import { resumeQueuedMessages, sendHeldQueueNow } from '../../../lib/api';
import { Text } from '../../ui/text';
import { TRAY_ROW_HEIGHT, TrayDivider, useTrayTheme } from '../activity/ComposerTray';

export type QueueRow = ReturnType<typeof embedQueueRows.parse>[number];

/** Why Send now on a row held by background work is not an ordinary send. */
export const SEND_NOW_DETAIL = 'Send now may add it to the work still running.';

export const queueCount = (rows: QueueRow[]) => (rows.length === 1 ? 'Queued' : `${rows.length} queued`);

/** The paused queue head's own Send now or Resume, apart from any held batch. */
export function QueueHeadAction({ chatId, head }: { chatId: string; head: QueueRow }) {
  const t = useTrayTheme();
  const [pending, setPending] = useState(false);
  if (!head.pauseReason) return null;
  const sendNow = head.heldByWork === true;
  const run = () => {
    setPending(true);
    const request = sendNow ? sendHeldQueueNow(chatId, head.messageId) : resumeQueuedMessages(chatId);
    void request
      .catch(() => Alert.alert(sendNow ? 'Could not send the queued message' : 'Could not resume the queue'))
      .finally(() => setPending(false));
  };
  return (
    <Pressable
      testID={sendNow ? 'queue-send-now' : 'queue-resume'}
      accessibilityRole="button"
      accessibilityHint={sendNow ? SEND_NOW_DETAIL : 'Sends the queue once the agent is idle.'}
      disabled={pending}
      onPress={run}
      style={{
        minHeight: TRAY_ROW_HEIGHT,
        paddingHorizontal: 12,
        justifyContent: 'center',
        opacity: pending ? 0.4 : 1,
      }}
    >
      <Text style={{ color: t.accent, fontSize: 13, fontWeight: '600' }}>{sendNow ? 'Send now' : 'Resume'}</Text>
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
    <>
      <TrayDivider />
      <View testID="chat-queue-line" className="flex-row items-center" style={{ minHeight: TRAY_ROW_HEIGHT }}>
        <View className="flex-row items-center" style={{ flex: 1, minWidth: 0, gap: 7, paddingLeft: 12 }}>
          <Icon size={14} color={head.pauseReason ? t.amber : t.text3} />
          <Text style={{ flex: 1, color: t.text2, fontSize: 13, fontWeight: '600' }}>{label}</Text>
        </View>
        <QueueHeadAction chatId={chatId} head={head} />
      </View>
    </>
  );
}
