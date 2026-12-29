import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Chat } from '@qlan-ro/mainframe-types';
import { isTerminalTaskStatus } from '@qlan-ro/mainframe-types';
import { Text } from '../ui/text';
import { useCancelTask } from '../../hooks/useCancelTask';
import { useHeaderTheme } from './HeaderFrame';

interface Props {
  title: string;
  /** Absent when it can't be stopped alone. */
  onStop?: () => void;
  stopping?: boolean;
}

/** Stands in for the composer under an agent the main agent leads. */
export function AgentFooter({ title, onStop, stopping = false }: Props) {
  const insets = useSafeAreaInsets();
  const t = useHeaderTheme();
  return (
    <View
      testID="chat-read-only-note"
      className="min-h-14 flex-row items-center"
      style={{
        gap: 12,
        paddingLeft: 36,
        paddingRight: 16,
        paddingBottom: insets.bottom,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: t.hairline,
      }}
    >
      <Text style={{ flex: 1, color: t.text2, fontSize: 13 }}>Read-only. The main agent leads it.</Text>
      {onStop && (
        <Pressable
          testID="chat-agent-stop"
          accessibilityRole="button"
          accessibilityLabel={`Stop ${title}`}
          accessibilityState={{ busy: stopping, disabled: stopping }}
          disabled={stopping}
          onPress={onStop}
          className="min-h-11 flex-row items-center"
          style={{ gap: 8, paddingHorizontal: 8, opacity: stopping ? 0.5 : 1 }}
        >
          <Text style={{ color: t.red, fontSize: 15, fontWeight: '500' }}>{stopping ? 'Stopping…' : 'Stop'}</Text>
          <View style={{ width: 14, height: 14, borderRadius: 2, backgroundColor: t.red }} />
        </Pressable>
      )}
    </View>
  );
}

/** A delegated task is its own chat, and its parent's worker stops it. */
export function TaskFooter({ chat }: { chat: Chat | undefined }) {
  const { pending, cancel } = useCancelTask(chat?.parentChatId ?? '');
  const task = chat?.delegation;
  const going = chat?.parentChatId && task && !isTerminalTaskStatus(task.status);
  return (
    <AgentFooter
      title={chat?.title ?? 'delegated task'}
      stopping={task ? pending.has(task.taskId) : false}
      onStop={going ? () => void cancel(task.taskId) : undefined}
    />
  );
}
