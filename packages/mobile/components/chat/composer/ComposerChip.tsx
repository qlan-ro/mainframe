import { View, Pressable } from 'react-native';
import { Text } from '../../ui/text';
import { ChevronDown } from 'lucide-react-native';
import type { LucideIcon } from 'lucide-react-native';
import { useColorScheme } from 'nativewind';
import { MV_DARK, MV_LIGHT } from '../../../theme/tokens';

interface ComposerChipProps {
  touch?: boolean;
  shrink?: boolean;
  dot?: string;
  icon?: LucideIcon;
  iconColor?: string;
  label?: string;
  suffix?: string | null;
  permissionMismatch?: boolean;
  active?: boolean;
  onPress?: () => void;
  testID?: string;
}

/** A single toolbar selector chip: dot/icon + label + optional dim suffix (VCChip). */
export function ComposerChip({
  touch,
  shrink,
  dot,
  icon: Icon,
  iconColor,
  label,
  suffix,
  permissionMismatch,
  active,
  onPress,
  testID,
}: ComposerChipProps) {
  const { colorScheme } = useColorScheme();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const iconOnly = !label;
  const canShrink = touch && shrink;
  const suffixStyle = { color: t.text3, fontSize: 13, fontWeight: '500' as const };

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={
        testID === 'composer-chip-plan' ? 'Plan mode' : touch ? [label, suffix].filter(Boolean).join(' ') : undefined
      }
      onPress={onPress}
      className="flex-row items-center"
      style={{
        gap: iconOnly ? 0 : 5,
        height: touch ? 44 : 30,
        flexShrink: canShrink ? 1 : 0,
        minWidth: touch ? 44 : undefined,
        width: iconOnly ? (touch ? 44 : 30) : undefined,
        justifyContent: 'center',
        paddingLeft: iconOnly ? 0 : touch ? 6 : 8,
        paddingRight: iconOnly ? 0 : touch ? 6 : 9,
        borderRadius: iconOnly ? 15 : 9,
        backgroundColor: active ? `rgba(${t.accentRGB},0.12)` : t.chipBg,
        borderWidth: 0.5,
        borderColor: active ? `rgba(${t.accentRGB},0.28)` : 'transparent',
      }}
    >
      {dot ? <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: dot }} /> : null}
      {Icon ? <Icon size={iconOnly ? 16 : 13} color={active ? t.accent : (iconColor ?? t.text2)} /> : null}
      {label ? (
        <Text
          numberOfLines={1}
          style={{
            flexShrink: canShrink ? 1 : 0,
            color: active ? t.accent : t.text,
            fontSize: 13,
            fontWeight: '600',
            letterSpacing: -0.1,
          }}
        >
          {label}
          {canShrink && suffix ? <Text style={suffixStyle}>{` ${suffix}`}</Text> : null}
        </Text>
      ) : null}
      {!touch && suffix ? (
        <Text numberOfLines={1} style={suffixStyle}>
          {suffix}
        </Text>
      ) : null}
      {permissionMismatch ? (
        <View
          testID="permission-mode-mismatch"
          accessible={false}
          style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: t.amber }}
        />
      ) : null}
      {!iconOnly ? (
        <ChevronDown size={touch ? 10 : 12} color={active ? t.accent : t.text3} style={{ marginLeft: -1 }} />
      ) : null}
    </Pressable>
  );
}
