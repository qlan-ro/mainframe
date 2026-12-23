import { Pressable } from 'react-native';
import { ChevronLeft } from 'lucide-react-native';
import { useUniwind } from 'uniwind';
import { MV_DARK, MV_LIGHT } from '../../../theme/tokens';

export function SheetBackButton({ onPress, testID }: { onPress: () => void; testID?: string }) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel="Back"
      onPress={onPress}
      hitSlop={8}
      className="h-7 w-7 items-center justify-center rounded-full bg-mv-chip-bg"
    >
      <ChevronLeft size={17} color={t.accent} />
    </Pressable>
  );
}
