import { Pressable, View } from 'react-native';
import { Check, ChevronRight, Clock, Minus, TriangleAlert } from 'lucide-react-native';
import { useUniwind } from 'uniwind';
import { openScreen } from '../../lib/open-screen';
import type { RunStep } from '../../lib/run-steps';
import { hexAlpha, MV_DARK, MV_LIGHT } from '../../theme/tokens';
import { Spin } from '../ui/spin';
import { Text } from '../ui/text';

const STATE_WORDS: Record<RunStep['state'], string> = {
  running: 'Running',
  waiting: 'Waiting',
  succeeded: 'Done',
  failed: 'Failed',
  skipped: 'Skipped',
  unstarted: 'Not started',
};

function Mark({ state }: Pick<RunStep, 'state'>) {
  const t = useUniwind().theme === 'dark' ? MV_DARK : MV_LIGHT;
  if (state === 'unstarted') {
    return (
      <View className="h-6 w-6 items-center justify-center">
        <View className="h-2.5 w-2.5 rounded-full border border-mv-text-3" />
      </View>
    );
  }
  const color = state === 'succeeded' ? t.green : state === 'failed' ? t.red : t.text3;
  const Icon = { succeeded: Check, failed: TriangleAlert, skipped: Minus, waiting: Clock, running: null }[state];
  return (
    <View
      className="h-6 w-6 items-center justify-center rounded-full"
      style={{ backgroundColor: hexAlpha(color, 0.13) }}
    >
      {Icon ? <Icon size={13} color={color} strokeWidth={2} /> : <Spin size={13} />}
    </View>
  );
}

function Words({ step }: { step: RunStep }) {
  const { label, state, text, duration, chatId } = step;
  const t = useUniwind().theme === 'dark' ? MV_DARK : MV_LIGHT;
  const muted = state === 'unstarted' || state === 'skipped';
  return (
    <View className="min-w-0 flex-1 pb-5">
      <View className="min-h-6 flex-row items-center gap-2">
        <Text className={`min-w-0 flex-1 text-mv-17 ${muted ? 'text-mv-text-3' : 'font-semibold text-mv-text'}`}>
          {label}
        </Text>
        {duration && <Text className="text-mv-13 text-mv-text-3">{duration}</Text>}
        {chatId && <ChevronRight size={16} color={t.text3} />}
      </View>
      {text && (
        <Text
          numberOfLines={state === 'failed' ? undefined : 2}
          className={`mt-0.5 text-mv-15 ${state === 'failed' ? 'text-mv-red' : 'text-mv-text-2'}`}
        >
          {text}
        </Text>
      )}
    </View>
  );
}

export function RunStepRow({ step, last }: { step: RunStep; last: boolean }) {
  const { id, chatId, label, state } = step;
  const row = (
    <>
      <View className="items-center">
        <Mark state={state} />
        {!last && <View className="w-0.5 flex-1 bg-mv-border" />}
      </View>
      <Words step={step} />
    </>
  );
  const name = `${label}, ${STATE_WORDS[state]}`;
  if (!chatId) {
    return (
      <View testID={`run-step-${id}`} className="flex-row gap-3">
        {row}
      </View>
    );
  }
  return (
    <Pressable
      testID={`run-step-${id}`}
      accessibilityRole="button"
      accessibilityLabel={`${name}. Open session`}
      className="flex-row gap-3 active:opacity-60"
      onPress={() => openScreen(`/chat/${chatId}`)}
    >
      {row}
    </Pressable>
  );
}
