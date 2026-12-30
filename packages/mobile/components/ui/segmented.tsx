import { View, Pressable } from 'react-native';
import { Text } from './text';
import { useUniwind } from 'uniwind';
import { MV_LIGHT, MV_DARK, MV_SHADOWS } from '../../theme/tokens';

interface SegmentedControlProps {
  options: string[];
  value: string;
  onChange: (value: string) => void;
  testID?: string;
}

/**
 * The selected pill's appearance is driven via the `style` prop, not by toggling
 * className. Toggling a box-shadow/pseudo-class utility between renders makes
 * NativeWind "upgrade" the component after the initial render, which throws while
 * serialising props for its dev warning (react-native-css-interop render-component).
 */
export function SegmentedControl({ options, value, onChange, testID = 'segmented' }: SegmentedControlProps) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;

  return (
    <View testID={testID} className="flex-row rounded-[9px] bg-mv-chip-bg p-0.5">
      {options.map((option) => {
        const selected = option === value;
        return (
          <Pressable
            key={option}
            testID={`${testID}-${option}`}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            hitSlop={{ top: 7, bottom: 7 }}
            onPress={() => onChange(option)}
            className="flex-1 rounded-[7px] py-[7px]"
            style={
              selected
                ? {
                    backgroundColor: t.content,
                    borderWidth: 0.5,
                    borderColor: t.border,
                    shadowColor: MV_SHADOWS[t.name].shadowColor,
                    shadowOffset: { width: 0, height: 1 },
                    shadowOpacity: 0.12,
                    shadowRadius: 2,
                    elevation: 1,
                  }
                : undefined
            }
          >
            <Text className="text-center text-mv-14 font-semibold" style={{ color: selected ? t.text : t.text2 }}>
              {option}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
