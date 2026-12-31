import { FadingName } from '../ui/fading-name';
import { Spin } from '../ui/spin';
import { Pressable, View } from 'react-native';
import { Text } from '../ui/text';
interface ListRowProps {
  /** The row waits for this person, so its warning is a request and not a problem. */
  waiting?: boolean;
  running?: boolean;
  title: string;
  worker?: string;
  detail: string;
  shortDetail?: string;
  /** What waits for the person, or keeps the row from opening, such as an offline worker. Leads the detail. */
  warning?: string;
  /** The project, for a screen reader that reaches the row without its header. Left out where the title says it. */
  context?: string;
  /** Set where projects and their rows share a card: the project leads, its rows stand under it. */
  level?: 'project' | 'under';
  onPress: () => void;
  testID: string;
}

const ROW = { project: 'px-4', under: 'pl-8 pr-4', flat: 'px-4' };
const NAME = { project: 'text-mv-16 font-semibold', under: 'text-mv-15', flat: 'text-mv-15 font-medium' };

export function ListRow({
  waiting,
  running,
  title,
  worker,
  detail,
  shortDetail,
  warning,
  context,
  level,
  onPress,
  testID,
}: ListRowProps) {
  const status = [warning, running && shortDetail && 'Working', detail].filter(Boolean).join(' · ');
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={[context, title, worker, status].filter(Boolean).join(', ')}
      onPress={onPress}
      className={`min-h-11 flex-row items-center gap-3 py-3 ${ROW[level ?? 'flat']}`}
    >
      <FadingName
        fill
        className={`${NAME[level ?? 'flat']} ${warning && !waiting ? 'text-mv-text-3' : 'text-mv-text'}`}
      >
        {title}
      </FadingName>
      {worker && (
        <Text numberOfLines={1} className="max-w-[30%] text-mv-13 text-mv-text-3">
          {worker}
        </Text>
      )}
      {(status || waiting || running) && (
        <View className="flex-row items-center gap-1.5" style={{ maxWidth: '48%' }}>
          {waiting && <View className="size-2 rounded-full bg-mv-amber" />}
          {running && <Spin size={13} />}
          <Text
            numberOfLines={1}
            className={`shrink text-mv-13 ${waiting && warning ? 'text-mv-amber' : 'text-mv-text-3'}`}
          >
            {[warning, shortDetail ?? detail].filter(Boolean).join(' · ')}
          </Text>
        </View>
      )}
    </Pressable>
  );
}
