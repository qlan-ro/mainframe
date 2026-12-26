import { SheetOptions } from '../../ui/sheet-options';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Text } from '../../ui/text';
import { ChevronRight } from 'lucide-react-native';
import { useUniwind } from 'uniwind';
import { MV_DARK, MV_LIGHT } from '../../../theme/tokens';
import { SheetRow } from '../../ui/sheet-row';
import { ModelRow } from './ModelRow';
import { ProviderSegmented } from './ProviderSegmented';
import type { ComposerConfig, ComposerFeature } from './useComposerConfig';

interface ModelSheetBodyProps {
  config: ComposerConfig;
  onNavigate: (view: 'perm' | 'features') => void;
  testID?: string;
}

function featuresSummary(features: ComposerFeature[]): string {
  const on = features.filter((f) => f.on);
  if (on.length === 0) return 'Off';
  if (on.length === 1) return on[0]!.label;
  return `${on.length} on`;
}

function DrillValue({ value }: { value: string }) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  return (
    <View className="flex-row items-center" style={{ gap: 4, maxWidth: '55%' }}>
      <Text className="text-mv-text-3" style={{ fontSize: 16, flexShrink: 1 }}>
        {value}
      </Text>
      <ChevronRight size={16} color={t.text4} />
    </View>
  );
}

const SWITCH_NOTE = 'Switching keeps this chat. The new provider gets its history with your next message.';

export function ModelSheetBody({ config, onNavigate, testID = 'model-sheet' }: ModelSheetBodyProps) {
  const current = config.providers.find((p) => p.id === config.resolvedAdapterId) ?? config.providers[0];
  // A chat with history only browses other providers' catalogs; picking a model there switches it.
  const [browsingId, setBrowsingId] = useState<string | undefined>();
  useEffect(() => setBrowsingId(undefined), [current?.id]);
  const browsing = config.providerSwitchable ? config.providers.find((p) => p.id === browsingId) : undefined;
  const active = browsing ?? current;
  const switching = config.providerSwitchable && active !== undefined && active.id !== current?.id;
  return (
    <>
      {config.providers.length > 0 ? (
        <ProviderSegmented
          providers={config.providers}
          activeId={active?.id}
          locked={config.providerLocked}
          lockNote={config.providerLockNote}
          switchNote={config.providerSwitchable ? SWITCH_NOTE : null}
          onSelect={config.providerSwitchable ? setBrowsingId : config.setProvider}
          testID={`${testID}-provider`}
        />
      ) : null}
      {active ? (
        <ModelList key={active.id} active={active} config={config} switching={switching} testID={testID} />
      ) : null}

      <ModelSettings config={config} onNavigate={onNavigate} testID={testID} />
    </>
  );
}

function ModelSettings({ config, onNavigate, testID }: ModelSheetBodyProps) {
  return (
    <View style={{ marginHorizontal: 16, marginBottom: 8 }}>
      <Text
        className="uppercase text-mv-text-3"
        style={{ fontSize: 13, fontWeight: '600', letterSpacing: 0.04 * 13, paddingHorizontal: 4, paddingBottom: 7 }}
      >
        Permissions &amp; features
      </Text>
      <View className="overflow-hidden rounded-r13 border-hairline border-mv-border bg-mv-content">
        <SheetRow
          first
          testID={`${testID}-perm-row`}
          title="Permission mode"
          right={<DrillValue value={config.effectivePermissionLabel ?? config.perm.label} />}
          onPress={() => onNavigate('perm')}
        />
        {config.planSupported && (
          <SheetRow
            title="Plan mode"
            testID={`${testID}-plan-row`}
            checked={config.planMode}
            onPress={config.togglePlan}
          />
        )}
        {config.features.length > 0 ? (
          <SheetRow
            testID={`${testID}-features-row`}
            title="Features"
            right={<DrillValue value={featuresSummary(config.features)} />}
            onPress={() => onNavigate('features')}
          />
        ) : null}
      </View>
    </View>
  );
}

function ModelList({
  active,
  config,
  switching,
  testID,
}: {
  active: ComposerConfig['providers'][number];
  config: ComposerConfig;
  switching: boolean;
  testID: string;
}) {
  return (
    <View style={{ marginHorizontal: 16, marginBottom: 14 }}>
      <View className="overflow-hidden rounded-r13 border-hairline border-mv-border bg-mv-content">
        <SheetOptions
          items={active.models}
          noun="models"
          name={(m) => m.label}
          select={(m) => (switching ? config.switchProvider(active.id, m.id) : config.setModel(active.id, m.id))}
        >
          {(m, i, choose) => (
            <ModelRow
              key={m.id}
              testID={`${testID}-model-${m.id}`}
              first={i === 0}
              model={m}
              selected={m.id === config.resolvedModelId && active.id === config.resolvedAdapterId}
              effort={config.effortForModel(m)}
              onSelect={choose}
              onSetEffort={config.setEffort}
            />
          )}
        </SheetOptions>
      </View>
    </View>
  );
}
