import { TouchableOpacity } from 'react-native';
import { useUniwind } from 'uniwind';
import { Text } from '../../ui/text';
import { MV_DARK, MV_LIGHT } from '../../../theme/tokens';

export function QueueAction({ label, testID, onPress }: { label: string; testID?: string; onPress: () => void }) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  return (
    <TouchableOpacity
      accessibilityRole="button"
      testID={testID}
      onPress={onPress}
      style={{
        minHeight: 44,
        minWidth: 44,
        justifyContent: 'center',
        alignItems: 'center',
        paddingHorizontal: 10,
        borderRadius: 7,
        backgroundColor: t.chipBg,
      }}
    >
      <Text style={{ color: t.text2, fontSize: 12, fontWeight: '600' }}>{label}</Text>
    </TouchableOpacity>
  );
}
