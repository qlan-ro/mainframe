import type { Ref } from 'react';
import { Text as RNText, TextInput as RNTextInput } from 'react-native';
import type { TextInstance, TextProps, TextInputInstance, TextInputProps } from 'react-native';

/**
 * iOS Dynamic Type reaches 3.1x at the largest accessibility size. This design is
 * built on fixed-height chrome — the 52px tab pill, 34px chips, 44px rows — which
 * clips labels and collides rows well before that, so every string gets a ceiling.
 * React 19 dropped `defaultProps` for function components, so the cap has to come
 * from a wrapper rather than a one-line mutation of RN's Text at boot.
 */
export const MV_MAX_FONT_SCALE = 1.3;

/** Reading surfaces scroll instead of clipping, so transcript bodies can grow further. */
export const MV_MAX_FONT_SCALE_CONTENT = 1.8;

export function Text({
  maxFontSizeMultiplier = MV_MAX_FONT_SCALE,
  ref,
  ...props
}: TextProps & { ref?: Ref<TextInstance> }) {
  return <RNText ref={ref} maxFontSizeMultiplier={maxFontSizeMultiplier} {...props} />;
}

/** The imperative handle (`focus`, `blur`) still belongs to RN's TextInput, not the wrapper. */
export type TextInputHandle = TextInputInstance;

export function TextInput({
  maxFontSizeMultiplier = MV_MAX_FONT_SCALE,
  ref,
  ...props
}: TextInputProps & { ref?: Ref<TextInputHandle> }) {
  return <RNTextInput ref={ref} maxFontSizeMultiplier={maxFontSizeMultiplier} {...props} />;
}
