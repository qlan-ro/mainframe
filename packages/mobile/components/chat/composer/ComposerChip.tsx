import { hexAlpha } from '../../../theme/tokens';
import { View, Pressable } from 'react-native';
import { Text } from '../../ui/text';
import { ChevronDown } from 'lucide-react-native';
import type { LucideIcon } from 'lucide-react-native';
import { useUniwind } from 'uniwind';
import { MV_DARK, MV_LIGHT } from '../../../theme/tokens';

interface ComposerChipProps {
  touch?: boolean;
  shrink?: boolean;
  hideLabel?: boolean;
  hideSuffix?: boolean;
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

type ChipTokens = typeof MV_LIGHT | typeof MV_DARK;

function chipStyle(t: ChipTokens, { touch, shrink, active, hideLabel }: ComposerChipProps, iconOnly: boolean) {
  return {
    gap: iconOnly ? 0 : 5,
    height: touch ? 44 : 30,
    flexShrink: touch && shrink ? 1 : 0,
    minWidth: touch ? 44 : undefined,
    width: iconOnly ? (touch ? 44 : 30) : undefined,
    justifyContent: 'center' as const,
    paddingLeft: iconOnly ? 0 : touch ? 6 : 8,
    paddingRight: iconOnly ? 0 : touch ? 6 : 9,
    borderRadius: iconOnly && !hideLabel ? 15 : 9,
    backgroundColor: touch ? undefined : active ? hexAlpha(t.accent, 0.12) : t.chipBg,
    borderWidth: touch ? 0 : 0.5,
    borderColor: active ? hexAlpha(t.accent, 0.28) : 'transparent',
  };
}

export function ComposerChip(props: ComposerChipProps) {
  const {
    touch,
    hideLabel,
    dot,
    icon: Icon,
    iconColor,
    label,
    suffix,
    permissionMismatch,
    active,
    onPress,
    testID,
  } = props;
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const iconOnly = hideLabel || !label;
  const prefix = testID === 'composer-chip-permission' && hideLabel ? 'Permission mode:' : undefined;
  const touchLabel = [prefix, label, suffix && `· ${suffix}`].filter(Boolean).join(' ');

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={active === undefined ? undefined : { selected: active }}
      accessibilityLabel={testID === 'composer-chip-plan' ? 'Plan mode' : touch ? touchLabel : undefined}
      onPress={onPress}
      className="flex-row items-center"
      style={chipStyle(t, props, iconOnly)}
    >
      {dot ? <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: dot }} /> : null}
      {Icon ? <Icon size={touch ? 20 : iconOnly ? 16 : 13} color={active ? t.accent : (iconColor ?? t.text2)} /> : null}
      <ChipLabel {...props} tokens={t} />
      {permissionMismatch ? <MismatchDot color={t.amber} /> : null}
      {!iconOnly ? (
        <ChevronDown size={touch ? 10 : 12} color={active ? t.accent : t.text3} style={{ marginLeft: -1 }} />
      ) : null}
    </Pressable>
  );
}

function MismatchDot({ color }: { color: string }) {
  return (
    <View
      testID="permission-mode-mismatch"
      accessible={false}
      style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: color }}
    />
  );
}

function ChipLabel({
  touch,
  shrink,
  hideLabel,
  active,
  label,
  suffix,
  hideSuffix,
  tokens: t,
}: ComposerChipProps & { tokens: ChipTokens }) {
  const suffixStyle = { color: t.text3, fontSize: 13, fontWeight: '500' as const };
  if (!label || hideLabel)
    return !touch && suffix ? <Text numberOfLines={1} style={suffixStyle}>{`· ${suffix}`}</Text> : null;
  const labelText = (
    <Text
      numberOfLines={1}
      style={{
        flexShrink: touch && shrink ? 1 : 0,
        color: active ? t.accent : t.text,
        fontSize: 13,
        fontWeight: '600',
        letterSpacing: -0.1,
      }}
    >
      {label}
    </Text>
  );
  if (!touch)
    return (
      <>
        {labelText}
        {suffix ? <Text numberOfLines={1} style={suffixStyle}>{`· ${suffix}`}</Text> : null}
      </>
    );
  if (!shrink || !suffix || hideSuffix) return labelText;
  // Stacked so a narrow toolbar shortens the model name, never the effort word.
  return (
    <View style={{ flexShrink: 1, minWidth: 0 }}>
      {labelText}
      <Text numberOfLines={1} style={{ color: t.text3, fontSize: 11.5, fontWeight: '500', lineHeight: 14 }}>
        {suffix}
      </Text>
    </View>
  );
}
