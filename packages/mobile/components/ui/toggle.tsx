import { useEffect } from 'react';
import { Pressable } from 'react-native';
import Animated, { useSharedValue, useAnimatedStyle, withTiming } from 'react-native-reanimated';
import { HEX_BLACK, MV_TOGGLE_TRACK } from '../../theme/tokens';

interface ToggleProps {
  value: boolean;
  onValueChange?: (value: boolean) => void;
  /** What it switches, read by a screen reader. */
  label: string;
  disabled?: boolean;
  testID?: string;
}

export function Toggle({ value, onValueChange, label, disabled, testID = 'toggle' }: ToggleProps) {
  const progress = useSharedValue(value ? 1 : 0);

  useEffect(() => {
    progress.value = withTiming(value ? 1 : 0, { duration: 180 });
  }, [progress, value]);

  const trackStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
  }));

  const thumbStyle = useAnimatedStyle(() => ({
    left: 2 + progress.value * 20,
  }));

  return (
    <Pressable
      testID={testID}
      accessibilityRole="switch"
      accessibilityLabel={label}
      hitSlop={7}
      accessibilityState={{ checked: value, disabled }}
      disabled={disabled}
      onPress={() => onValueChange?.(!value)}
      className={`h-[31px] w-[51px] shrink-0 rounded-2xl ${disabled ? 'opacity-50' : ''}`}
      style={{ backgroundColor: MV_TOGGLE_TRACK }}
    >
      <Animated.View className="absolute inset-0 rounded-2xl bg-mv-accent" style={trackStyle} />
      <Animated.View
        className="absolute top-0.5 h-[27px] w-[27px] rounded-[14px] bg-mv-on-accent"
        style={[
          {
            shadowColor: HEX_BLACK,
            shadowOffset: { width: 0, height: 3 },
            shadowOpacity: 0.15,
            shadowRadius: 4,
            elevation: 3,
          },
          thumbStyle,
        ]}
      />
    </Pressable>
  );
}
