import { useEffect, type ReactNode } from 'react';
import { AccessibilityInfo, Keyboard, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useUniwind } from 'uniwind';
import { ChevronDown, ChevronUp, CircleX, Search } from 'lucide-react-native';
import { Text, TextInput } from '../ui/text';
import { Spin } from '../ui/spin';
import { FIND_QUERY_MAX_LENGTH } from '@qlan-ro/mainframe-client-core/embed/bridge';
import { MV_DARK, MV_LIGHT } from '../../theme/tokens';
import { useKeyboardUp } from '../../hooks/useKeyboardUp';
import { KeyboardDock } from './KeyboardDock';
import type { TranscriptFindState } from './embed/useTranscriptFind';

interface ChatFindBarProps {
  state: TranscriptFindState | null;
  query: string;
  onQuery: (query: string) => void;
  onStep: (direction: 'next' | 'prev') => void;
  onClose: () => void;
}

/** Find in chat, in the composer's place while it is open. The transcript searches and highlights. */
export function ChatFindBar({ state, query, onQuery, onStep, onClose }: ChatFindBarProps) {
  const { theme } = useUniwind();
  const t = theme === 'dark' ? MV_DARK : MV_LIGHT;
  const insets = useSafeAreaInsets();
  const keyboardUp = useKeyboardUp();
  const current = query && state?.query === query ? state : null;
  const total = current?.total ?? 0;
  const settled = Boolean(current) && !(current?.loading && total === 0);
  const step = (direction: 'next' | 'prev') => {
    Keyboard.dismiss();
    onStep(direction);
  };

  return (
    <KeyboardDock>
      <View
        testID="chat-find-bar"
        style={{ paddingHorizontal: 8, paddingTop: 6, paddingBottom: keyboardUp ? 10 : Math.max(insets.bottom, 10) }}
      >
        {settled && <FindNote state={current} />}
        <View className="flex-row items-center">
          <FindField
            query={query}
            onChange={onQuery}
            onFocus={() => query && onQuery(query)}
            onSubmit={() => step('next')}
            count={<FindCount query={query} settled={settled} state={current} color={t.text3} />}
          />
          <StepButton label="Previous match" icon={ChevronUp} disabled={total === 0} onPress={() => step('prev')} />
          <StepButton label="Next match" icon={ChevronDown} disabled={total === 0} onPress={() => step('next')} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Done"
            onPress={onClose}
            className="min-h-11 justify-center pl-1 pr-2"
          >
            <Text className="text-mv-17 font-semibold" style={{ color: t.accentInk }}>
              Done
            </Text>
          </Pressable>
        </View>
      </View>
    </KeyboardDock>
  );
}

function FindNote({ state }: { state: TranscriptFindState | null }) {
  const note = state?.error ?? (state?.truncated ? 'Stepping through the newest 2,000 matches' : null);
  if (!note) return null;
  return (
    <Text
      accessibilityRole={state?.error ? 'alert' : undefined}
      className={`px-2 pb-1.5 text-mv-13 ${state?.error ? 'text-mv-red' : 'text-mv-text-3'}`}
    >
      {note}
    </Text>
  );
}

function FindField({
  query,
  onChange,
  onFocus,
  onSubmit,
  count,
}: {
  query: string;
  onChange: (query: string) => void;
  onFocus: () => void;
  onSubmit: () => void;
  count: ReactNode;
}) {
  const { theme } = useUniwind();
  const t = theme === 'dark' ? MV_DARK : MV_LIGHT;
  return (
    <View
      className="flex-1 flex-row items-center rounded-r11 border-hairline border-mv-border bg-mv-content pl-3"
      style={{ minHeight: 44, gap: 8 }}
    >
      <Search size={17} color={t.text3} />
      <TextInput
        testID="chat-find-input"
        accessibilityLabel="Find in chat"
        autoFocus
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
        maxLength={FIND_QUERY_MAX_LENGTH}
        submitBehavior="blurAndSubmit"
        keyboardAppearance={t.name}
        className="flex-1 text-mv-text"
        style={{ fontSize: 17, paddingVertical: 10 }}
        placeholder="Find in chat"
        placeholderTextColor={t.text3}
        value={query}
        onChangeText={onChange}
        onFocus={onFocus}
        onSubmitEditing={onSubmit}
      />
      {count}
      {query ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Clear search"
          onPress={() => onChange('')}
          className="h-11 w-10 items-center justify-center"
        >
          <CircleX size={17} color={t.text4} />
        </Pressable>
      ) : null}
    </View>
  );
}

function FindCount({
  query,
  settled,
  state,
  color,
}: {
  query: string;
  settled: boolean;
  state: TranscriptFindState | null;
  color: string;
}) {
  const label = settled && !state?.error ? (state?.total ? `${state.current} of ${state.total}` : 'No results') : null;
  useEffect(() => {
    if (label) AccessibilityInfo.announceForAccessibility(label);
  }, [label]);
  if (!query) return null;
  if (!settled) return <Spin size={14} color={color} />;
  return label ? (
    <Text className="text-mv-15 text-mv-text-3" style={{ fontVariant: ['tabular-nums'] }}>
      {label}
    </Text>
  ) : null;
}

function StepButton({
  label,
  icon: Icon,
  disabled,
  onPress,
}: {
  label: string;
  icon: typeof ChevronUp;
  disabled: boolean;
  onPress: () => void;
}) {
  const { theme } = useUniwind();
  const t = theme === 'dark' ? MV_DARK : MV_LIGHT;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      className="h-11 w-11 items-center justify-center"
      style={{ opacity: disabled ? 0.35 : 1 }}
    >
      <Icon size={22} color={t.accentInk} />
    </Pressable>
  );
}
