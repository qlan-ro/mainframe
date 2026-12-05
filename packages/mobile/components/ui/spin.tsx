import { useEffect } from 'react';
import { useColorScheme } from 'nativewind';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { HEX_BLACK, HEX_WHITE, MV_DARK, MV_LIGHT, hexAlpha } from '../../theme/tokens';

/** Spec draws the dim arc as `${color}40` — hex 0x40, i.e. 25% alpha. */
const DIM_ALPHA = 0.25;

function dimBorderColor(color: string): string {
  if (color.startsWith('#')) return hexAlpha(color, DIM_ALPHA);
  if (color === 'white') return hexAlpha(HEX_WHITE, DIM_ALPHA);
  if (color === 'black') return hexAlpha(HEX_BLACK, DIM_ALPHA);
  return `${color}40`;
}

interface SpinProps {
  color?: string;
  size?: number;
  testID?: string;
}

export function Spin({ color, size = 14, testID = 'spin' }: SpinProps) {
  const { colorScheme } = useColorScheme();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const resolvedColor = color || t.accent;
  const rotation = useSharedValue(0);

  useEffect(() => {
    rotation.value = withRepeat(withTiming(360, { duration: 1100, easing: Easing.linear }), -1, false);
  }, [rotation]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${rotation.value}deg` }],
  }));

  return (
    <Animated.View
      testID={testID}
      style={[
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          borderWidth: 1.5,
          borderColor: dimBorderColor(resolvedColor),
          borderTopColor: resolvedColor,
        },
        animatedStyle,
      ]}
    />
  );
}
