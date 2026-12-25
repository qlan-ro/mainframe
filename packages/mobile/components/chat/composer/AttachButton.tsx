import { Pressable } from 'react-native';
import { Plus } from 'lucide-react-native';
import { useUniwind } from 'uniwind';
import { MV_DARK, MV_LIGHT } from '../../../theme/tokens';

export function AttachButton({ touch, onAttach }: { touch?: boolean; onAttach: () => void }) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  return (
    <Pressable
      testID="composer-attach"
      accessibilityRole="button"
      accessibilityLabel="Add attachment"
      onPress={onAttach}
      hitSlop={touch ? 0 : 7}
      className="items-center justify-center"
      style={{
        width: touch ? 44 : 30,
        height: touch ? 44 : 30,
        borderRadius: 15,
        backgroundColor: touch ? undefined : t.chipBg,
        flexShrink: 0,
      }}
    >
      <Plus size={touch ? 22 : 18} color={t.text2} />
    </Pressable>
  );
}
