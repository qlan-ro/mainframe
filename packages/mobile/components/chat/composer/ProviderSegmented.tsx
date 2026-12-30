import { View, Pressable } from 'react-native';
import { Text } from '../../ui/text';
import { Lock } from 'lucide-react-native';
import { useUniwind } from 'uniwind';
import { MV_DARK, MV_LIGHT } from '../../../theme/tokens';
import type { CatalogProvider } from './config-data';

interface ProviderSegmentedProps {
  providers: CatalogProvider[];
  activeId: string | undefined;
  locked: boolean;
  /** Why the tabs are inert when the daemon could switch; defaults to the "start a new session" copy. */
  lockNote?: string | null;
  /** Shown under the tabs when picking another provider's model switches this chat in place. */
  switchNote?: string | null;
  onSelect: (providerId: string) => void;
  testID?: string;
}

/** Provider chooser above the model list; inert while a switch is unavailable (mirrors desktop). */
export function ProviderSegmented({
  providers,
  activeId,
  locked,
  lockNote,
  switchNote,
  onSelect,
  testID = 'provider-segmented',
}: ProviderSegmentedProps) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const lockedOut = locked && providers.length > 1;

  return (
    <View style={{ marginHorizontal: 16, marginBottom: 12 }}>
      <View className="flex-row flex-wrap" style={{ gap: 6 }}>
        {providers.map((p) => {
          const active = p.id === activeId;
          return (
            <Pressable
              key={p.id}
              testID={`${testID}-${p.id}`}
              accessibilityRole="button"
              accessibilityState={{ selected: active, disabled: lockedOut && !active }}
              hitSlop={{ top: 6, bottom: 6 }}
              disabled={lockedOut && !active}
              onPress={() => onSelect(p.id)}
              className="flex-row items-center"
              style={{
                gap: 7,
                paddingHorizontal: 12,
                paddingVertical: 7,
                borderRadius: 999,
                backgroundColor: active ? t.accent : t.chipBg,
                opacity: lockedOut && !active ? 0.4 : 1,
              }}
            >
              <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: active ? t.onAccent : p.color }} />
              <Text style={{ fontSize: 14, fontWeight: '600', color: active ? t.onAccent : t.text2 }}>{p.name}</Text>
            </Pressable>
          );
        })}
      </View>
      {lockedOut ? (
        <View className="flex-row items-center" style={{ gap: 5, paddingTop: 8, paddingHorizontal: 4 }}>
          <Lock size={12} color={t.text3} />
          <Text className="text-mv-text-3" style={{ fontSize: 12.5 }} testID={`${testID}-locked`}>
            {lockNote ?? 'Locked for this session — start a new session to switch providers.'}
          </Text>
        </View>
      ) : switchNote && providers.length > 1 ? (
        <Text
          className="text-mv-text-3"
          style={{ fontSize: 12.5, paddingTop: 8, paddingHorizontal: 4 }}
          testID={`${testID}-switch-note`}
        >
          {switchNote}
        </Text>
      ) : null}
    </View>
  );
}
