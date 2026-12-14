import { expect, it } from 'vitest';
import type { AdapterModel, ProviderConfig } from '@qlan-ro/mainframe-types';
import type { DraftCfg } from '../../runtime/draft-config';
import { resolveDraftDefaults } from '../resolve-draft-defaults';

const opus: AdapterModel = {
  id: 'opus',
  label: 'Opus',
  isDefault: true,
  supportedEfforts: ['low', 'high', 'xhigh'],
  defaultEffort: 'low',
  supportsFast: true,
  supportsUltracode: true,
  supportsAdaptiveThinking: true,
};
const sonnet: AdapterModel = {
  id: 'sonnet',
  label: 'Sonnet',
  supportedEfforts: ['medium'],
  supportsFast: false,
  supportsUltracode: false,
  supportsAdaptiveThinking: false,
};
const ALL_FEATURES: ProviderConfig = {
  defaultFast: 'true',
  defaultUltracode: 'true',
  defaultAdaptiveThinking: 'true',
};
const INHERITED: DraftCfg = {
  projectId: 'p1',
  adapterId: 'claude',
  model: 'default',
  permissionMode: 'default',
  planMode: false,
  effort: null,
  fast: false,
  ultracode: false,
  adaptiveThinking: false,
};

it.each<[string, ProviderConfig | undefined, Partial<DraftCfg>]>([
  ['inherits the CLI model, whatever the catalog recommends, with no provider settings', undefined, {}],
  [
    'takes every configured default',
    {
      defaultModel: 'opus',
      defaultMode: 'yolo',
      defaultPlanMode: 'true',
      defaultEffort: 'high',
      defaultFast: 'true',
      defaultUltracode: 'false',
      defaultAdaptiveThinking: 'true',
    },
    { model: 'opus', permissionMode: 'yolo', planMode: true, effort: 'high', fast: true, adaptiveThinking: true },
  ],
  ['keeps a configured model absent from the catalog', { defaultModel: 'stale' }, { model: 'stale' }],
  ['forces off features an inherited model does not report', ALL_FEATURES, {}],
  ['forces off features the model does not support', { ...ALL_FEATURES, defaultModel: 'sonnet' }, { model: 'sonnet' }],
  ['leaves an unchosen effort to the daemon', { defaultModel: 'opus' }, { model: 'opus', effort: null }],
  ['clamps the effort to the model', { defaultModel: 'opus', defaultEffort: 'max' }, { model: 'opus', effort: 'low' }],
  [
    'raises the effort to xhigh with ultracode',
    { defaultModel: 'opus', defaultEffort: 'low', defaultUltracode: 'true' },
    { model: 'opus', effort: 'xhigh', ultracode: true },
  ],
])('%s', (_what, provider, expected) => {
  const adapter = {
    id: 'claude',
    name: 'Claude',
    description: 'Claude Code',
    installed: true,
    models: [sonnet, opus],
    capabilities: { planMode: true },
  };
  expect(resolveDraftDefaults('p1', adapter, provider)).toEqual({ ...INHERITED, ...expected });
});
