import { useCallback, useEffect, useRef, type ComponentType, type RefCallback } from 'react';
import { Pressable, type TextInputProps } from 'react-native';
import { TextInput } from './ui/text';
import { CodeBoxes } from './ui/code-boxes';

interface Focusable {
  focus: () => void;
}

interface Props {
  value: string;
  onChange: (next: string) => void;
  onComplete?: () => void;
  length?: number;
  /**
   * Callers inside a sheet must pass `BottomSheetTextInput` — @gorhom only lifts the sheet
   * above the keyboard for its own input, and that component throws outside a sheet context.
   */
  InputComponent?: ComponentType<TextInputProps & { ref?: RefCallback<unknown> }>;
}

const DEFAULT_LENGTH = 6;
/** Clear text over the boxes. iOS hides a view without opacity from VoiceOver. */
const INVISIBLE = { position: 'absolute', inset: 0, color: 'transparent' } as const;

export function PairCodeInput({
  value,
  onChange,
  onComplete,
  length = DEFAULT_LENGTH,
  InputComponent = TextInput,
}: Props) {
  const ref = useRef<Focusable | null>(null);
  // A callback ref, not an object ref: @gorhom and RN type their input instances
  // differently, and only `focus()` is common to both.
  const setRef: RefCallback<unknown> = useCallback((node) => {
    ref.current = (node as Focusable | null) ?? null;
  }, []);
  const completedFor = useRef<string | null>(null);

  useEffect(() => {
    if (!onComplete) return;
    if (value.length === length && completedFor.current !== value) {
      completedFor.current = value;
      onComplete();
    } else if (value.length < length) {
      completedFor.current = null;
    }
  }, [value, length, onComplete]);

  const handleChange = (next: string) => {
    const clean = next
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, length);
    onChange(clean);
  };

  const chars = Array.from({ length }, (_, i) => value[i] ?? '');
  const focus = Math.min(value.length, length - 1);

  return (
    // Not one element to a screen reader: the field inside is what takes the code.
    <Pressable accessible={false} onPress={() => ref.current?.focus()} className="w-full">
      <CodeBoxes testID="pair-code-input-box" chars={chars} focus={focus} />
      <InputComponent
        testID="pair-code-input-hidden"
        accessibilityLabel="Pairing code"
        ref={setRef}
        value={value}
        onChangeText={handleChange}
        maxLength={length}
        autoCapitalize="characters"
        autoCorrect={false}
        keyboardType="default"
        textContentType="oneTimeCode"
        caretHidden
        selectionColor="transparent"
        style={INVISIBLE}
      />
    </Pressable>
  );
}
