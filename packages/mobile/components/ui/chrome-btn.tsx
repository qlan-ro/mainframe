import type { LucideIcon } from 'lucide-react-native';
import { Pressable } from 'react-native';
import { useUniwind } from 'uniwind';
import { MV_DARK, MV_LIGHT } from '../../theme/tokens';

interface ChromeBtnProps {
  icon: LucideIcon;
  /** Read by a screen reader: the button shows an icon only. */
  label: string;
  color: string;
  disabled?: boolean;
  onPress?: () => void;
  testID: string;
}

/** A round icon button in a header or a list row. It draws 30 pt and takes taps on 44. */
export function ChromeBtn({ icon: Icon, label, color, disabled, onPress, testID }: ChromeBtnProps) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      disabled={disabled}
      hitSlop={7}
      style={{
        width: 30,
        height: 30,
        borderRadius: 15,
        backgroundColor: t.chipBg,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: disabled ? 0.4 : 1,
      }}
    >
      <Icon color={color} size={15} />
    </Pressable>
  );
}
