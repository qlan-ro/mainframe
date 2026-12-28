import { View, Pressable } from 'react-native';
import { Text } from '../../ui/text';
import { ChevronDown } from 'lucide-react-native';
import { useUniwind } from 'uniwind';
import { MV_DARK, MV_LIGHT } from '../../../theme/tokens';
import type { ComposerConfig } from './useComposerConfig';

interface Props {
  config: ComposerConfig;
  compact?: boolean;
  onPress: () => void;
}

export function ComposerChip({ config, compact, onPress }: Props) {
  const { theme } = useUniwind();
  const t = theme === 'dark' ? MV_DARK : MV_LIGHT;
  const mode = config.effectivePermissionLabel ?? (config.planMode ? 'Planning' : config.perm.label);
  const requested = config.requestedPermissionLabel && `· Requested: ${config.requestedPermissionLabel}`;
  const color = mode === 'Unattended' ? t.amber : mode === 'Planning' ? t.accent : t.text2;
  const label = [config.modelLabel, config.effortLabel, `Permission mode: ${mode}`].filter(Boolean).join(' · ');
  return (
    <Pressable
      testID="composer-chip-model"
      accessibilityRole="button"
      accessibilityLabel={requested ? `${label} ${requested}` : label}
      onPress={onPress}
      className="flex-row items-center"
      style={{ minWidth: 44, minHeight: 44, flexShrink: 1, gap: 5, paddingHorizontal: 4 }}
    >
      <View style={{ flexShrink: 1 }}>
        {!compact && (
          <View className="flex-row items-center" style={{ gap: 4 }}>
            <Text numberOfLines={1} style={{ flexShrink: 1, color: t.text, fontSize: 13, fontWeight: '600' }}>
              {config.modelLabel}
            </Text>
            {config.effortLabel && <Text style={{ color: t.text3, fontSize: 13 }}>{config.effortLabel}</Text>}
          </View>
        )}
        <View className="flex-row items-center" style={{ gap: 4 }}>
          <Text numberOfLines={1} style={{ color, fontSize: 13, fontWeight: '600' }}>
            {mode}
          </Text>
          {requested && !compact && (
            <Text numberOfLines={1} style={{ flexShrink: 1, color: t.text3, fontSize: 12 }}>
              {requested}
            </Text>
          )}
        </View>
      </View>
      {requested && (
        <View
          testID="permission-mode-mismatch"
          style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: t.amber }}
        />
      )}
      {!compact && <ChevronDown size={10} color={t.text3} />}
    </Pressable>
  );
}
