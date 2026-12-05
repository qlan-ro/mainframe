import { View } from 'react-native';
import { useColorScheme } from 'nativewind';
import { Text } from '../../ui/text';
import { ProviderLogo } from '../../ui/provider-logo';
import { MV_ADAPTERS, MV_DARK, MV_LIGHT } from '../../../theme/tokens';
import { useAdaptersStore } from '../../../store/adapters';
import { buildProviders } from '../composer/config-data';
import { providerSwitchDetails, providerSwitchLabel, type ProviderSwitchDetails } from '../../../lib/chat-segments';
import { Pill } from './Pill';

/**
 * The divider a provider segment opens with (a switch between providers, or a
 * fresh session on the same one). Tap expands the target model and the closed
 * segment's totals, as the desktop marker's hint does.
 */
export function ProviderSwitchPill({ marker }: { marker: ProviderSwitchDetails }) {
  const { colorScheme } = useColorScheme();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const adapters = useAdaptersStore((s) => s.adapters);
  const modelLabel =
    marker.toModel == null
      ? null
      : (buildProviders(adapters)
          .find((p) => p.id === marker.toAdapterId)
          ?.models.find((m) => m.id === marker.toModel)?.label ?? marker.toModel);
  const details = providerSwitchDetails(marker, modelLabel);

  return (
    <View testID={`provider-switch-${marker.segmentId}`}>
      <Pill
        retainId={marker.segmentId}
        body={details.map((line) => (
          <Text key={line} style={{ color: t.text3, fontSize: 12.5, lineHeight: 18 }}>
            {line}
          </Text>
        ))}
      >
        <ProviderLogo adapter={marker.toAdapterId} size={12} color={MV_ADAPTERS[marker.toAdapterId]?.c ?? t.text3} />
        <Text style={{ color: t.text2, fontSize: 12.5, fontWeight: '500', flexShrink: 1 }}>
          {providerSwitchLabel(marker)}
        </Text>
      </Pill>
    </View>
  );
}
