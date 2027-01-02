import type { AdapterInfo, FeatureKey, ProviderConfig } from '@qlan-ro/mainframe-types';
import { TUNABLE_FEATURES, clampEffortToSupported } from '@qlan-ro/mainframe-types';
import { selectedModel, withCliModel } from '@/lib/cli-model';
import type { DraftCfg } from '../runtime/draft-config';

export function resolveDraftDefaults(
  projectId: string | null,
  adapter: AdapterInfo,
  provider?: ProviderConfig,
  cliModel?: string | null,
  modelId: string | undefined = provider?.defaultModel,
): DraftCfg {
  const catalog = withCliModel(adapter, cliModel);
  const model = selectedModel(catalog, modelId);
  if (!model) throw new Error('Cannot initialize draft: adapter has no models');

  const features: Record<FeatureKey, boolean> = {
    fast: false,
    ultracode: false,
    adaptiveThinking: false,
  };
  for (const feature of TUNABLE_FEATURES) {
    features[feature.key] = Boolean(model[feature.capability] && provider?.[feature.providerDefault] === 'true');
  }

  // Unchosen stays null, so the daemon resolves it: the CLI's own configuration outranks the catalog.
  const chosen = provider?.defaultEffort ?? null;
  const effort = features.ultracode
    ? 'xhigh'
    : chosen && model.supportedEfforts
      ? clampEffortToSupported(chosen, model.supportedEfforts, model.defaultEffort)
      : chosen;

  return {
    projectId,
    adapterId: adapter.id,
    model: model.id,
    permissionMode: provider?.defaultMode ?? 'default',
    planMode: provider?.defaultPlanMode === 'true',
    effort,
    fast: features.fast,
    ultracode: features.ultracode,
    adaptiveThinking: features.adaptiveThinking,
  };
}

export function supportedDraft(adapter: AdapterInfo, draft: DraftCfg): DraftCfg {
  return draft.permissionMode === 'auto' && !adapter.capabilities.autoMode
    ? { ...draft, permissionMode: 'default' }
    : draft;
}
