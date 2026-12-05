import type { DisplayMessage } from '@qlan-ro/mainframe-types';
import { Alert, View } from 'react-native';
import { useColorScheme } from 'nativewind';
import { resumeQueuedMessages, sendHeldQueueNow } from '../../../lib/api';
import { MV_DARK, MV_LIGHT } from '../../../theme/tokens';
import { Text } from '../../ui/text';
import { QueueAction } from './QueueAction';

/** Why Send now on a row held by background work is not an ordinary send. */
export const SEND_NOW_DETAIL = 'Send now may add it to the work still running.';

/**
 * The paused queue head's action. A head held by background work offers Send now for that row; any other pause
 * offers Resume, which still waits until the provider is idle.
 */
export function QueueResume({ chatId, messages }: { chatId: string; messages: readonly DisplayMessage[] }) {
  const { colorScheme } = useColorScheme();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const queueHead = messages.find((message) => message.metadata?.queued);
  if (!queueHead?.metadata?.pauseReason || queueHead.metadata.queueDelivery) return null;

  if (queueHead.metadata.queueHeldByWork === true) {
    return (
      <View style={{ alignSelf: 'flex-end', alignItems: 'flex-end', gap: 4 }}>
        <Text style={{ color: t.text3, fontSize: 12 }}>{SEND_NOW_DETAIL}</Text>
        <QueueAction
          label="Send now"
          testID="queue-send-now"
          onPress={() => {
            void sendHeldQueueNow(chatId, queueHead.id).catch(() => Alert.alert('Could not send the queued message'));
          }}
        />
      </View>
    );
  }

  return (
    <View style={{ alignSelf: 'flex-end' }}>
      <QueueAction
        label="Resume"
        onPress={() => {
          void resumeQueuedMessages(chatId).catch(() => Alert.alert('Could not resume the queue'));
        }}
      />
    </View>
  );
}
