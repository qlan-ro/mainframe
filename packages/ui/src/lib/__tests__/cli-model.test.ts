import { expect, it } from 'vitest';
import type { AdapterInfo, AdapterModel } from '@qlan-ro/mainframe-types';
import { modelChoices, resolveModel, selectedModel, withCliModel } from '../cli-model';
import { resolveDraftDefaults } from '@/features/sessions/new-thread/resolve-draft-defaults';

const claude = (...models: AdapterModel[]) => ({ id: 'claude', name: 'Claude Code', models }) as AdapterInfo;
const rowsOf = (adapter: AdapterInfo, savedId: string) =>
  modelChoices(adapter, savedId).map(({ id, label }) => [id, label]);

const cliDefault: AdapterModel = { id: 'default', label: 'Use Claude Code’s setting', isDefault: true };
const opus1M: AdapterModel = {
  id: 'opus[1m]',
  label: 'Opus 5.5',
  resolvedModel: 'claude-opus-5-5[1m]',
  description: 'Opus with 1M context',
  contextWindow: 1_000_000,
  supportedEfforts: ['high'],
};
const opusNative1M: AdapterModel = { ...opus1M, id: 'opus', resolvedModel: 'claude-opus-5-5' };
const opus250K: AdapterModel = { ...opusNative1M, contextWindow: 250_000, supportedEfforts: ['medium'] };
const catalog = claude(cliDefault, opus1M);

it.each<[string, AdapterModel[], string, AdapterModel]>([
  [
    'an unknown ID from a known family stays itself',
    [opus1M],
    'claude-opus-custom',
    { id: 'claude-opus-custom', label: 'claude-opus-custom' },
  ],
  [
    'an ambiguous match is not guessed',
    [opus1M, { ...opus1M, id: 'other-alias' }],
    'claude-opus-5-5',
    { id: 'claude-opus-5-5', label: 'claude-opus-5-5' },
  ],
  [
    'an endpoint-specific alias does not answer for the native model',
    [{ ...opusNative1M, id: 'cliproxy/opus', group: 'CLIProxy' }],
    'claude-opus-5-5',
    { id: 'claude-opus-5-5', label: 'claude-opus-5-5' },
  ],
  [
    'an explicit 1M choice does not borrow the base context limit',
    [{ id: 'opus', label: 'Opus 5.5 · 250K', contextWindow: 250_000 }],
    'opus[1m]',
    { id: 'opus[1m]', label: 'Opus 5.5 · 1M' },
  ],
  [
    'a reported context window wins over the ID suffix',
    [{ ...opus1M, contextWindow: 900_000 }],
    'opus[1m]',
    { ...opus1M, contextWindow: 900_000, label: 'Opus 5.5 · 900K' },
  ],
])('resolveModel: %s', (_name, models, id, expected) => {
  expect(resolveModel({ models }, id)).toEqual(expected);
});

it.each<[string, AdapterInfo, string, Partial<AdapterModel>, string[][]]>([
  [
    'a bare alias borrows capabilities, not context, and leaves the 1M variant selectable',
    catalog,
    'opus',
    { label: 'Opus 5.5', supportedEfforts: ['high'], contextWindow: undefined, description: undefined },
    [
      ['opus', 'Opus 5.5'],
      ['default', 'Use Claude Code’s setting'],
      ['opus[1m]', 'Opus 5.5 · 1M'],
    ],
  ],
  [
    'an exact variant wins and both context windows stay',
    claude(opus1M, opus250K),
    'opus',
    { label: 'Opus 5.5 · 250K', contextWindow: 250_000, supportedEfforts: ['medium'] },
    [
      ['opus[1m]', 'Opus 5.5 · 1M'],
      ['opus', 'Opus 5.5 · 250K'],
    ],
  ],
  [
    'a pinned resolved ID reuses its row',
    catalog,
    'claude-opus-5-5[1m]',
    { label: 'Opus 5.5 · 1M', contextWindow: 1_000_000 },
    [
      ['default', 'Use Claude Code’s setting'],
      ['claude-opus-5-5[1m]', 'Opus 5.5 · 1M'],
    ],
  ],
  [
    'a concrete Codex ID reuses its row',
    {
      id: 'codex',
      models: [{ id: 'gpt-6', label: 'GPT 6', resolvedModel: 'gpt-6-2026-09-01', contextWindow: 400_000 }],
    } as AdapterInfo,
    'gpt-6-2026-09-01',
    { label: 'GPT 6 · 400K' },
    [['gpt-6-2026-09-01', 'GPT 6 · 400K']],
  ],
  [
    'a context of 2^20 tokens reads as 1M',
    { id: 'grok', models: [{ id: 'kimi-k3', label: 'Kimi K3', contextWindow: 1_048_576 }] } as AdapterInfo,
    'kimi-k3',
    { label: 'Kimi K3 · 1M' },
    [['kimi-k3', 'Kimi K3 · 1M']],
  ],
  ...['opus', 'opus[1m]'].map((savedId): [string, AdapterInfo, string, Partial<AdapterModel>, string[][]] => [
    `equivalent native-1M variants merge under the saved ${savedId}`,
    claude(cliDefault, opus1M, opusNative1M),
    savedId,
    { label: 'Opus 5.5 · 1M' },
    [
      ['default', 'Use Claude Code’s setting'],
      [savedId, 'Opus 5.5 · 1M'],
    ],
  ]),
  [
    'unrelated aliases and routed endpoints stay separate',
    claude(
      opusNative1M,
      { ...opusNative1M, id: 'advisor' },
      { ...opusNative1M, id: 'cliproxy/opus', group: 'CLIProxy' },
    ),
    'opus',
    { label: 'Opus 5.5 · 1M' },
    [
      ['opus', 'Opus 5.5 · 1M'],
      ['advisor', 'Opus 5.5 · 1M'],
      ['cliproxy/opus', 'Opus 5.5 · 1M'],
    ],
  ],
  [
    'an inherited model names its context window once',
    withCliModel(catalog, 'claude-opus-5-5[1m]'),
    'default',
    { label: 'Use Claude Code’s setting · Opus 5.5 · 1M' },
    [
      ['default', 'Use Claude Code’s setting · Opus 5.5 · 1M'],
      ['opus[1m]', 'Opus 5.5 · 1M'],
    ],
  ],
])('saved selection: %s', (_name, adapter, savedId, selected, rows) => {
  expect(selectedModel(adapter, savedId)).toMatchObject({ id: savedId, ...selected });
  expect(rowsOf(adapter, savedId)).toEqual(rows);
});

it('inherits the configured CLI model without pinning it or hiding explicit choices', () => {
  const fable = { id: 'fable', label: 'Fable 5.1', resolvedModel: 'claude-fable-5-1', supportedEfforts: ['high'] };
  const models = claude(
    { id: 'default', label: 'Default - Opus 5', resolvedModel: 'claude-opus-5', isDefault: true },
    { id: 'claude-opus-5', label: 'Opus 5' },
    fable as AdapterModel,
  );
  const inherited = (cliModel: string | null) => withCliModel(models, cliModel).models;

  expect(inherited('claude-fable-5-1')[0]).toMatchObject({
    id: 'default',
    label: 'Use Claude Code’s setting · Fable 5.1',
    resolvedModel: 'claude-fable-5-1',
    supportedEfforts: ['high'],
  });
  expect(inherited(null)[0]).toMatchObject({ label: 'Use Claude Code’s setting', resolvedModel: undefined });
  expect(inherited('private-model').map(({ id, label }) => [id, label])).toEqual([
    ['default', 'Use Claude Code’s setting · private-model'],
    ['claude-opus-5', 'Opus 5'],
    ['fable', 'Fable 5.1'],
  ]);

  const adapter = withCliModel(models, 'claude-fable-5-1');
  expect(resolveDraftDefaults('project', adapter, undefined, 'claude-fable-5-1')).toMatchObject({
    model: 'default',
    effort: null,
  });
  expect(resolveDraftDefaults('project', adapter, { defaultModel: 'claude-opus-5' }).model).toBe('claude-opus-5');
});
