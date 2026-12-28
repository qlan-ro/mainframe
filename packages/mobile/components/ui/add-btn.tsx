import { Plus } from 'lucide-react-native';
import { Pressable } from 'react-native';
import { MV_LIGHT } from '../../theme/tokens';

/** The round blue + of a page. It draws 30 pt and takes taps on 44. */
export function AddBtn({ label, onPress, testID }: { label: string; onPress: () => void; testID: string }) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={7}
      className="size-[30px] items-center justify-center rounded-full bg-mv-accent"
    >
      <Plus size={17} color={MV_LIGHT.onAccent} />
    </Pressable>
  );
}
