import { FadingName } from '../ui/fading-name';
import { Spin } from '../ui/spin';
import { Pressable, View } from 'react-native';
import { Text } from '../ui/text';
interface ListRowProps {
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
      {(waiting || warning === 'Needs you') && <View className="size-2 rounded-full bg-mv-amber" />}
      <FadingName fill className="text-mv-15 font-medium text-mv-text">
        {title}
      </FadingName>
      {running && <Spin size={13} />}
      {status ? (
        <Text
          numberOfLines={1}
          style={{ maxWidth: '48%' }}
          className={warning === 'Needs you' ? 'text-mv-13 text-mv-amber' : 'text-mv-13 text-mv-text-3'}
        >
          {status}
        </Text>
      ) : null}
    </Pressable>
  );
}
