import { useState } from 'react';
import { View, Pressable, type AccessibilityActionEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { Text } from '../../ui/text';
import { useUniwind } from 'uniwind';
import type { EffortLevel } from '@qlan-ro/mainframe-types';
import { MV_DARK, MV_LIGHT, type MVTheme } from '../../../theme/tokens';
import { EFFORT_LABELS } from './config-data';

interface EffortSliderProps {
  efforts: EffortLevel[];
  value: EffortLevel | null;
  locked: boolean;
  onSelect: (effort: EffortLevel) => void;
  testID?: string;
}

const TRACK = 36;
const THUMB = 30;
const DOT = 5;
const LABEL_HEIGHT = 18;
/** Narrower than this, neighbouring names would touch. */
const NAME_WIDTH = 64;
const STEPS = [{ name: 'increment' }, { name: 'decrement' }];

const label = (effort: EffortLevel) => (effort === 'max' ? 'Max' : EFFORT_LABELS[effort]);

function useSlide({ efforts, value, locked, onSelect }: EffortSliderProps, width: number) {
  const [dragged, setDragged] = useState<number | null>(null);
  const last = efforts.length - 1;
  const gap = last > 0 ? Math.max(0, width - TRACK) / last : 0;
  const nearest = (x: number) => (gap > 0 ? Math.min(last, Math.max(0, Math.round((x - TRACK / 2) / gap))) : 0);
  const pick = (index: number) => {
    const next = efforts[index];
    if (next && next !== value) onSelect(next);
  };
  // Sideways only, so a pull on the slider still moves the sheet up and down.
  const pan = Gesture.Pan()
    .enabled(!locked && last > 0)
    .activeOffsetX([-6, 6])
    .failOffsetY([-10, 10])
    .runOnJS(true)
    .onUpdate(({ x }) => setDragged(nearest(x)))
    .onEnd(({ x }) => pick(nearest(x)))
    .onFinalize(() => setDragged(null));
  const index = value ? efforts.indexOf(value) : -1;
  return { pan, pick, index, shown: dragged ?? index, at: (stop: number) => TRACK / 2 + stop * gap, gap };
}

/** One track for the effort of the model in use. It keeps its place, so another model never moves it. */
export function EffortSlider(props: EffortSliderProps) {
  const { efforts, value, locked, testID = 'effort' } = props;
  const { theme } = useUniwind();
  const t = theme === 'dark' ? MV_DARK : MV_LIGHT;
  const [width, setWidth] = useState(0);
  const { pan, pick, index, shown, at, gap } = useSlide(props, width);
  const step = ({ nativeEvent }: AccessibilityActionEvent) =>
    pick(index + (nativeEvent.actionName === 'increment' ? 1 : -1));
  return (
    <GestureDetector gesture={pan}>
      <View
        testID={testID}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="Effort"
        accessibilityValue={{ text: value ? label(value) : 'Not set' }}
        accessibilityState={{ disabled: locked }}
        accessibilityActions={locked ? undefined : STEPS}
        onAccessibilityAction={step}
        onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
        style={{ height: TRACK + 8 + LABEL_HEIGHT, opacity: locked ? 0.5 : 1 }}
      >
        <Track t={t} count={efforts.length} shown={shown} at={at} />
        {efforts.map((effort, stop) => (
          <Stop
            key={effort}
            testID={`${testID}-${effort}`}
            name={
              !width || gap >= NAME_WIDTH || stop === shown || isClear(stop, shown, efforts.length) ? label(effort) : ''
            }
            place={stop === 0 ? 'start' : stop === efforts.length - 1 ? 'end' : 'middle'}
            center={at(stop)}
            width={Math.max(gap, TRACK)}
            chosen={stop === shown}
            disabled={locked}
            onPress={() => pick(stop)}
          />
        ))}
      </View>
    </GestureDetector>
  );
}

/** In a narrow row only the ends keep their names, unless the chosen one stands beside them. */
const isClear = (stop: number, shown: number, count: number) =>
  (stop === 0 || stop === count - 1) && Math.abs(stop - shown) > 1;

function Track({ t, count, shown, at }: { t: MVTheme; count: number; shown: number; at: (stop: number) => number }) {
  return (
    <View
      className="absolute inset-x-0 top-0 overflow-hidden rounded-full"
      style={{ height: TRACK, backgroundColor: t.chipBg }}
    >
      {shown >= 0 && (
        <View
          className="absolute inset-y-0 left-0 rounded-full"
          style={{ width: at(shown) + TRACK / 2, backgroundColor: t.accent }}
        />
      )}
      {Array.from({ length: count }, (_, stop) => (
        <View
          key={stop}
          className="absolute rounded-full"
          style={{
            width: DOT,
            height: DOT,
            top: (TRACK - DOT) / 2,
            left: at(stop) - DOT / 2,
            opacity: 0.6,
            backgroundColor: stop < shown ? t.onAccent : t.text3,
          }}
        />
      ))}
      {shown >= 0 && (
        <View
          className="absolute rounded-full"
          style={{
            width: THUMB,
            height: THUMB,
            top: (TRACK - THUMB) / 2,
            left: at(shown) - THUMB / 2,
            backgroundColor: t.onAccent,
          }}
        />
      )}
    </View>
  );
}

interface StopProps {
  testID: string;
  name: string;
  place: 'start' | 'middle' | 'end';
  center: number;
  width: number;
  chosen: boolean;
  disabled: boolean;
  onPress: () => void;
}

const NAME_AT = { start: 'items-start', middle: 'items-center', end: 'items-end' } as const;

function Stop({ testID, name, place, center, width, chosen, disabled, onPress }: StopProps) {
  const left = place === 'start' ? 0 : place === 'end' ? center + TRACK / 2 - width : center - width / 2;
  return (
    <Pressable
      testID={testID}
      accessible={false}
      disabled={disabled}
      onPress={onPress}
      className={`absolute inset-y-0 justify-end ${NAME_AT[place]}`}
      style={{ left, width }}
    >
      <Text
        numberOfLines={1}
        className={chosen ? 'text-mv-13 font-semibold text-mv-text' : 'text-mv-13 text-mv-text-3'}
      >
        {name}
      </Text>
    </Pressable>
  );
}
