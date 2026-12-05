import { Pressable, View } from 'react-native';
import { Text } from '../ui/text';
import { Spin } from '../ui/spin';
import type { HistoryView } from '../../lib/acp/history';

interface HistoryEdgeRowProps {
  history: HistoryView | undefined;
  /** The transcript has at least one message — an empty chat keeps its own empty state. */
  hasMessages: boolean;
  onLoad: () => void;
}

/**
 * The top edge of a windowed transcript: a load action while the daemon still
 * holds older messages, a progress row while a page loads, and the beginning
 * marker once the first container is held. A daemon without windowing never
 * reports a floor, so its chats render no edge row at all.
 */
export function HistoryEdgeRow({ history, hasMessages, onLoad }: HistoryEdgeRowProps) {
  if (!history || !hasMessages) return null;
  if (history.loading) {
    return (
      <View
        testID="mf-history-loading"
        accessibilityLiveRegion="polite"
        className="flex-row items-center justify-center py-3"
        style={{ gap: 8 }}
      >
        <Spin size={14} />
        <Text className="text-mv-13 text-mv-text-3">Loading earlier messages…</Text>
      </View>
    );
  }
  if (history.error) {
    return (
      <Pressable
        testID="mf-history-error"
        accessibilityRole="button"
        accessibilityLabel="Retry loading earlier messages"
        onPress={onLoad}
        className="items-center py-3"
      >
        <Text className="text-mv-13 text-mv-red">Couldn’t load earlier messages. Tap to retry</Text>
      </Pressable>
    );
  }
  if (history.hasMore) {
    return (
      <Pressable
        testID="mf-history-earlier"
        accessibilityRole="button"
        accessibilityLabel="Load earlier messages"
        onPress={onLoad}
        className="items-center py-3"
      >
        <Text className="text-mv-13 font-semibold text-mv-accent">Earlier messages</Text>
      </Pressable>
    );
  }
  if (history.floorItemId === undefined) return null;
  return (
    <View testID="mf-history-beginning" className="items-center py-3">
      <Text className="text-mv-12 text-mv-text-3">Beginning of conversation</Text>
    </View>
  );
}
