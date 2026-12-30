import { useEffect } from 'react';
import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Text } from '../ui/text';
import Animated, {
  Easing,
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { BRAND, HEX_BLACK, MV_LIGHT, MV_SHADOWS, hexAlpha } from '../../theme/tokens';

const CYCLE_MS = 2300;
const SIDE =
  'M0 56C0 24 24 0 56 0H98Q127 0 149 22L208 84Q218 95 218 110V624C218 655 194 680 162 680H56C25 680 0 655 0 624Z';
const MIDDLE =
  'M248 163C248 137 278 125 298 145L327 175C347 196 381 196 401 175L430 145C450 125 480 137 480 163V533C480 565 455 590 424 590H304C273 590 248 565 248 533Z';
const shadow = MV_SHADOWS.light;

/** Irregular decaying bounce with squash-and-stretch + a synced contact shadow, mirroring mvDrop/mvSquash/mvDropShadow. */
export function BrandMark({ testID = 'brand-mark' }: { testID?: string }) {
  const progress = useSharedValue(0);

  useEffect(() => {
    progress.value = withRepeat(withTiming(1, { duration: CYCLE_MS, easing: Easing.linear }), -1, false);
  }, [progress]);

  const dropStyle = useAnimatedStyle(() => ({
    transform: [
      {
        translateY: interpolate(
          progress.value,
          [0, 0.14, 0.34, 0.5, 0.64, 0.84, 1],
          [0, -16, 0, -8, 0, -3, 0],
          Extrapolation.CLAMP,
        ),
      },
    ],
  }));

  const squashStyle = useAnimatedStyle(() => {
    const squashY = interpolate(
      progress.value,
      [0, 0.06, 0.14, 0.34, 0.4, 0.5, 0.58, 0.64, 0.7, 0.84, 0.9, 1],
      [1, 0.86, 1, 1, 0.92, 1, 1, 0.94, 1, 1, 0.96, 1],
      Extrapolation.CLAMP,
    );
    return { transform: [{ scaleY: squashY }, { scaleX: 1 + (1 - squashY) * 0.5 }] };
  });

  const shadowStyle = useAnimatedStyle(() => {
    const width = interpolate(
      progress.value,
      [0, 0.14, 0.34, 0.5, 0.64, 0.84, 1],
      [1, 0.68, 1, 0.84, 1, 0.92, 1],
      Extrapolation.CLAMP,
    );
    return { transform: [{ scaleX: width }], opacity: interpolate(width, [0.68, 1], [0.3, 0.55], Extrapolation.CLAMP) };
  });

  return (
    <View testID={testID} className="mb-11 items-center">
      <View className="mb-[18px] items-center">
        <Animated.View style={dropStyle}>
          <Animated.View
            style={[
              squashStyle,
              {
                width: 76,
                height: 76,
                borderRadius: 18,
                backgroundColor: BRAND.tile,
                shadowColor: shadow.shadowColor,
                shadowOffset: { width: 0, height: 12 },
                shadowOpacity: shadow.shadowOpacity,
                shadowRadius: 28,
                borderWidth: shadow.ringWidth,
                borderColor: shadow.ringColor,
                alignItems: 'center',
                justifyContent: 'center',
              },
            ]}
          >
            <Svg width={50} height={47} viewBox="0 0 728 680" fill={BRAND.mark}>
              <Path d={SIDE} />
              <Path d={MIDDLE} />
              <Path d={SIDE} transform="translate(728 0) scale(-1 1)" />
            </Svg>
          </Animated.View>
        </Animated.View>
        <Animated.View
          testID={`${testID}-shadow`}
          style={[
            shadowStyle,
            { width: 52, height: 9, borderRadius: 5, marginTop: 12, backgroundColor: hexAlpha(HEX_BLACK, 0.55) },
          ]}
        />
      </View>
      <Text style={{ color: MV_LIGHT.text, fontSize: 28, fontWeight: '800', letterSpacing: -0.5 }}>Mainframe</Text>
      <Text className="mt-1" style={{ color: MV_LIGHT.text3, fontSize: 15 }}>
        Your agents, in your pocket
      </Text>
    </View>
  );
}
