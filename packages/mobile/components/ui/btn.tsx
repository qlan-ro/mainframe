import type { ReactNode } from 'react';
import { Pressable } from 'react-native';
import { Text } from './text';
import { useUniwind } from 'uniwind';
import { MV_DARK, MV_LIGHT, hexAlpha } from '../../theme/tokens';

export type BtnKind = 'primary' | 'tinted' | 'secondary' | 'outline' | 'danger';

interface BtnProps {
  kind?: BtnKind;
  flex?: boolean;
  small?: boolean;
  disabled?: boolean;
  busy?: boolean;
  onPress?: () => void;
  /** Names what a repeated button acts on, such as the row it sits in. */
  accessibilityLabel?: string;
  children: ReactNode;
  testID?: string;
}

const BG_CLASSES: Record<BtnKind, string> = {
  primary: 'bg-mv-accent',
  tinted: '',
  secondary: 'bg-mv-chip-bg',
  // On a grey card, where the grey of `secondary` has no edge.
  outline: 'border-hairline border-mv-border-h bg-mv-content',
  danger: '',
};

const TEXT_CLASSES: Record<BtnKind, string> = {
  primary: 'text-mv-on-accent',
  tinted: 'text-mv-accent',
  secondary: 'text-mv-text',
  outline: 'text-mv-text',
  danger: 'text-mv-red',
};

export function Btn({
  kind = 'secondary',
  flex,
  small,
  disabled,
  busy,
  onPress,
  accessibilityLabel,
  children,
  testID = 'btn',
}: BtnProps) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const tintStyle =
    kind === 'tinted'
      ? { backgroundColor: hexAlpha(t.accent, 0.13) }
      : kind === 'danger'
        ? { backgroundColor: hexAlpha(t.red, 0.08) }
        : undefined;

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      hitSlop={small ? 5 : undefined}
      onPress={onPress}
      disabled={disabled || busy}
      accessibilityState={{ busy, disabled: disabled || busy }}
      className={[
        'items-center justify-center',
        small ? 'rounded-lg px-3.5 py-2' : 'rounded-r11 px-4 py-3',
        flex ? 'flex-1' : '',
        disabled ? 'opacity-50' : '',
        BG_CLASSES[kind],
      ].join(' ')}
      style={tintStyle}
    >
      {typeof children === 'string' ? (
        <Text className={`${small ? 'text-mv-15' : 'text-mv-17'} font-semibold ${TEXT_CLASSES[kind]}`}>{children}</Text>
      ) : (
        children
      )}
    </Pressable>
  );
}
