import { View } from 'react-native';
import { Text } from '../ui/text';
import { Btn } from '../ui/btn';

interface ChatLoadErrorProps {
  /** Why the chat did not load. */
  reason: string;
  onRetry: () => void;
}

/**
 * Shown in place of the history spinner when attaching to a chat or replaying its transcript failed.
 * Retry re-runs the open; a later successful reconnect clears the state without it.
 */
export function ChatLoadError({ reason, onRetry }: ChatLoadErrorProps) {
  return (
    <View
      testID="chat-load-error"
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      className="absolute inset-0 items-center justify-center px-8"
    >
      <Text className="text-center text-mv-17 font-semibold text-mv-text">Couldn’t load this chat</Text>
      <Text
        testID="chat-load-error-reason"
        className="mt-2 max-w-[300px] text-center text-mv-14 leading-5 text-mv-text-2"
      >
        {reason}
      </Text>
      <Text className="mt-1 max-w-[300px] text-center text-mv-13 text-mv-text-3">
        Its history is on the server — retrying reads it again.
      </Text>
      <View className="mt-5 w-full max-w-[220px]">
        <Btn testID="chat-load-retry" kind="primary" onPress={onRetry}>
          Retry
        </Btn>
      </View>
    </View>
  );
}
