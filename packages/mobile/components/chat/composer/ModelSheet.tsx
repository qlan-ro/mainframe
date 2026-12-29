import { SheetOptions } from '../../ui/sheet-options';
import { View } from 'react-native';
import { Text } from '../../ui/text';
import { ChevronRight } from 'lucide-react-native';
import { useUniwind } from 'uniwind';
import { MV_DARK, MV_LIGHT } from '../../../theme/tokens';
import { SheetRow } from '../../ui/sheet-row';
import { EffortSlider } from './EffortSlider';
import { shortList, purposeOf } from './model-list';
import { ModelRow } from './ModelRow';
import { ProviderSegmented } from './ProviderSegmented';
import type { ComposerConfig, ComposerFeature } from './useComposerConfig';

interface ModelSheetBodyProps {
  config: ComposerConfig;
  onNavigate: (view: 'perm' | 'features' | 'more') => void;
  /** A chat with history only browses other providers' catalogs; picking a model there switches it. */
  browsingId?: string;
  onBrowse?: (providerId: string) => void;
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

/** The provider whose models are listed: the one in use, or another one looked at before a switch. */
export function listedProvider(config: ComposerConfig, browsingId: string | undefined) {
  const current = config.providers.find((p) => p.id === config.resolvedAdapterId) ?? config.providers[0];
  const browsing = config.providerSwitchable ? config.providers.find((p) => p.id === browsingId) : undefined;
  const active = browsing ?? current;
  return { active, switching: active !== undefined && active.id !== current?.id };
}

export function ModelSheetBody(props: ModelSheetBodyProps) {
  const { config, onNavigate, browsingId, onBrowse, testID = 'model-sheet' } = props;
  const { active, switching } = listedProvider(config, browsingId);
  return (
    <>
      {config.providers.length > 0 ? (
        <ProviderSegmented
          providers={config.providers}
          activeId={active?.id}
          locked={config.providerLocked}
          lockNote={config.providerLockNote}
          switchNote={config.providerSwitchable ? SWITCH_NOTE : null}
          onSelect={config.providerSwitchable && onBrowse ? onBrowse : config.setProvider}
          testID={`${testID}-provider`}
        />
      ) : null}
      {active ? <NewestModels {...{ active, config, switching, testID }} onMore={() => onNavigate('more')} /> : null}
      {switching ? null : <EffortCard config={config} testID={testID} />}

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

interface ListProps {
  active: ComposerConfig['providers'][number];
  config: ComposerConfig;
  switching: boolean;
  testID: string;
}

const isCurrent = ({ active, config }: ListProps, modelId: string) =>
  modelId === config.resolvedModelId && active.id === config.resolvedAdapterId;
const pick = ({ active, config, switching }: ListProps, modelId: string) =>
  switching ? config.switchProvider(active.id, modelId) : config.setModel(active.id, modelId);

function NewestModels({ onMore, ...list }: ListProps & { onMore: () => void }) {
  const { active, config, switching, testID } = list;
  const { shown, more } = shortList(active.models, switching ? undefined : config.resolvedModelId);
  return (
    <View className="mx-4 mb-3.5 overflow-hidden rounded-r13 border-hairline border-mv-border bg-mv-content">
      {shown.map((model, i) => (
        <ModelRow
          key={model.id}
          testID={`${testID}-model-${model.id}`}
          first={i === 0}
          model={model}
          purpose={purposeOf(model, active.models)}
          selected={isCurrent(list, model.id)}
          onSelect={() => pick(list, model.id)}
        />
      ))}
      {more.length > 0 && (
        <SheetRow
          title="More models"
          testID={`${testID}-more-row`}
          right={<DrillValue value={String(more.length)} />}
          onPress={onMore}
        />
      )}
    </View>
  );
}

/** The models that wait behind the newest ones. A pick goes back to them. */
export function MoreModels({ config, browsingId, onDone, testID = 'model-sheet' }: MoreModelsProps) {
  const { active, switching } = listedProvider(config, browsingId);
  if (!active) return null;
  const list = { active, config, switching, testID };
  return (
    <View className="mx-4 mb-3.5 overflow-hidden rounded-r13 border-hairline border-mv-border bg-mv-content">
      <SheetOptions
        items={shortList(active.models, switching ? undefined : config.resolvedModelId).more}
        noun="models"
        name={(m) => m.label}
        select={(m) => {
          pick(list, m.id);
          onDone();
        }}
      >
        {(m, i, choose) => (
          <ModelRow
            key={m.id}
            testID={`${testID}-model-${m.id}`}
            first={i === 0}
            model={m}
            purpose={purposeOf(m, active.models)}
            selected={false}
            onSelect={choose}
          />
        )}
      </SheetOptions>
    </View>
  );
}

type MoreModelsProps = Pick<ModelSheetBodyProps, 'config' | 'browsingId' | 'testID'> & { onDone: () => void };

function EffortCard({ config, testID }: { config: ComposerConfig; testID: string }) {
  const { effort, supportedEfforts, effortLocked, effortAdjustable } = config;
  const missing =
    supportedEfforts.length > 0 ? 'The model this session runs isn’t known yet.' : 'This model has no effort levels.';
  const note = !effortAdjustable ? missing : effortLocked ? 'Ultracode pins effort to Extra-high.' : null;
  return (
    <View className="mx-4 mb-3.5">
      <Text className="px-1 pb-[7px] text-mv-13 font-semibold text-mv-text-3">Effort for {config.modelLabel}</Text>
      <View className="min-h-[92px] justify-center gap-2 rounded-r13 border-hairline border-mv-border bg-mv-content px-4 py-3.5">
        {effortAdjustable && (
          <EffortSlider
            efforts={supportedEfforts}
            value={effort}
            locked={effortLocked}
            onSelect={config.setEffort}
            testID={`${testID}-effort`}
          />
        )}
        {note && <Text className="text-mv-14 text-mv-text-3">{note}</Text>}
      </View>
    </View>
  );
}
