import { Pressable, View } from 'react-native';
import { useColorScheme } from 'nativewind';
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react-native';
import { Text, TextInput } from '../ui/text';
import { Spin } from '../ui/spin';
import { MV_DARK, MV_LIGHT } from '../../theme/tokens';
import type { ChatFind } from '../../hooks/useChatFind';

/** The daemon lists at most this many matches; the count still reads the exact total. */
const MATCH_LIMIT = 2000;

function statusOf(find: ChatFind): string | null {
  if (find.failed) return 'Couldn’t search this chat';
  if (find.opening) return 'Loading earlier messages…';
  if (find.truncated) return `Stepping covers the ${MATCH_LIMIT} newest matches`;
  return null;
}

function countOf(find: ChatFind): string {
  if (find.query.trim() === '' || find.searching) return '';
  return find.total === 0 ? '0/0' : `${find.position}/${find.total}`;
}

function IconButton({
  icon: Icon,
  label,
  testID,
  disabled,
  onPress,
}: {
  icon: typeof Search;
  label: string;
  testID: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  const { colorScheme } = useColorScheme();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={6}
      style={{ opacity: disabled ? 0.4 : 1, padding: 4 }}
    >
      <Icon size={18} color={t.text2} />
    </Pressable>
  );
}

/** Find in chat: the input, an exact whole-chat count, and stepping between matches. */
export function ChatFindBar({ find }: { find: ChatFind }) {
  const { colorScheme } = useColorScheme();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const status = statusOf(find);
  const stepDisabled = find.total === 0 || find.searching || find.opening;

  return (
    <View
      testID="chat-find-bar"
      className="border-b-hairline border-mv-border bg-mv-content px-3 py-2"
      style={{ gap: 4 }}
    >
      <View className="flex-row items-center" style={{ gap: 8 }}>
        <View
          className="flex-1 flex-row items-center rounded-r11 border-hairline border-mv-border bg-mv-window-bg px-3"
          style={{ minHeight: 36, gap: 8 }}
        >
          <Search size={16} color={t.text3} />
          <TextInput
            testID="chat-find-input"
            accessibilityLabel="Find in chat"
            autoFocus
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            className="flex-1 text-mv-text"
            style={{ fontSize: 15, paddingVertical: 7 }}
            placeholder="Find in chat"
            placeholderTextColor={t.text3}
            value={find.query}
            onChangeText={find.setQuery}
            onSubmitEditing={find.next}
          />
          {find.searching || find.opening ? <Spin size={13} testID="chat-find-busy" /> : null}
          <Text
            testID="chat-find-count"
            className="text-mv-12 text-mv-text-3"
            style={{ fontVariant: ['tabular-nums'] }}
          >
            {countOf(find)}
          </Text>
        </View>
        <IconButton
          testID="chat-find-previous"
          label="Previous match"
          icon={ChevronUp}
          disabled={stepDisabled}
          onPress={find.previous}
        />
        <IconButton
          testID="chat-find-next"
          label="Next match"
          icon={ChevronDown}
          disabled={stepDisabled}
          onPress={find.next}
        />
        <IconButton testID="chat-find-close" label="Close find" icon={X} onPress={find.close} />
      </View>
      {status ? (
        <Text testID="chat-find-status" accessibilityLiveRegion="polite" className="text-mv-12 text-mv-text-3">
          {status}
        </Text>
      ) : null}
    </View>
  );
}
