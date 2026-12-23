import { Pressable, View } from 'react-native';
import { ChevronRight, type LucideIcon } from 'lucide-react-native';
import { useUniwind } from 'uniwind';
import { Text } from '../ui/text';
import { MV_DARK, MV_LIGHT } from '../../theme/tokens';

interface ListRowProps {
  icon: LucideIcon;
  title: string;
  detail: string;
  /** What waits for the person, or keeps the row from opening, such as an offline worker. Leads the detail. */
  warning?: string;
  /** The project, for a screen reader that reaches the row without its header. */
  context: string;
  onPress: () => void;
  testID: string;
}

export function ListRow({ icon: Icon, title, detail, warning, context, onPress, testID }: ListRowProps) {
  const t = useUniwind().theme === 'dark' ? MV_DARK : MV_LIGHT;
  const status = [warning, detail].filter(Boolean).join(' · ');
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={[context, title, status].filter(Boolean).join(', ')}
      onPress={onPress}
      className="min-h-11 flex-row items-center gap-3 px-4 py-3"
    >
      <Icon size={18} color={t.text3} />
      <View className="min-w-0 flex-1">
        <Text numberOfLines={2} className="text-mv-16 font-semibold text-mv-text">
          {title}
        </Text>
        {status ? (
          <Text numberOfLines={2} className="mt-0.5 text-mv-13 text-mv-text-2">
            {warning ? <Text className="text-mv-amber">{warning}</Text> : null}
            {warning && detail ? ' · ' : ''}
            {detail}
          </Text>
        ) : null}
      </View>
      <ChevronRight size={15} color={t.text4} />
    </Pressable>
  );
}
