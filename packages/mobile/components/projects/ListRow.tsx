import { FadingName } from '../ui/fading-name';
import { Spin } from '../ui/spin';
import { Pressable, View } from 'react-native';
import { Text } from '../ui/text';
interface ListRowProps {
  /** The row waits for this person, so its warning is a request and not a problem. */
  waiting?: boolean;
  running?: boolean;
  title: string;
  detail: string;
  /** What waits for the person, or keeps the row from opening, such as an offline worker. Leads the detail. */
  warning?: string;
  /** The project, for a screen reader that reaches the row without its header. */
  context: string;
  onPress: () => void;
  testID: string;
}

export function ListRow({ waiting, running, title, detail, warning, context, onPress, testID }: ListRowProps) {
  const status = [warning, detail].filter(Boolean).join(' · ');
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={[context, title, status].filter(Boolean).join(', ')}
      onPress={onPress}
      className="min-h-11 flex-row items-center gap-3 px-4 py-3"
    >
      <FadingName fill className="text-mv-15 font-medium text-mv-text">
        {title}
      </FadingName>
      {(status || running) && (
        <View className="flex-row items-center gap-1.5" style={{ maxWidth: '48%' }}>
          {waiting && <View className="size-2 rounded-full bg-mv-amber" />}
          {running && <Spin size={13} />}
          <Text
            numberOfLines={1}
            className={`shrink text-mv-13 ${waiting && warning ? 'text-mv-amber' : 'text-mv-text-3'}`}
          >
            {status}
          </Text>
        </View>
      )}
    </Pressable>
  );
}
