import { describe, it, expect } from 'vitest';
import type { CatalogModel, CatalogProvider } from '../config-data';
import { newSessionSettings, resolveModel } from '../config-data';

function makeModel(id: string, overrides: Partial<CatalogModel> = {}): CatalogModel {
  return { id, label: id, supportedEfforts: [], ...overrides };
}

function makeProvider(id: string, models: CatalogModel[]): CatalogProvider {
  return { id, name: id, color: '#000000', planMode: false, models };
}

describe('resolveModel', () => {
  it('returns the model matching the explicit modelId', () => {
    const providers = [makeProvider('claude', [makeModel('sonnet'), makeModel('opus')])];

    const result = resolveModel(providers, 'claude', 'opus', undefined);

    expect(result).toEqual({ provider: providers[0], model: providers[0]!.models[1] });
  });

  it('falls back to the defaultModelId when modelId is undefined', () => {
    const providers = [makeProvider('claude', [makeModel('sonnet'), makeModel('opus')])];

    const result = resolveModel(providers, 'claude', undefined, 'opus');

    expect(result).toEqual({ provider: providers[0], model: providers[0]!.models[1] });
  });

  it("falls back to the provider's isDefault model when modelId and defaultModelId are both undefined", () => {
    const providers = [makeProvider('claude', [makeModel('sonnet'), makeModel('opus', { isDefault: true })])];

    const result = resolveModel(providers, 'claude', undefined, undefined);

    expect(result).toEqual({ provider: providers[0], model: providers[0]!.models[1] });
  });

  it('falls back to the first model when there is no modelId, defaultModelId, or isDefault model', () => {
    const providers = [makeProvider('claude', [makeModel('sonnet'), makeModel('opus')])];

    const result = resolveModel(providers, 'claude', undefined, undefined);

    expect(result).toEqual({ provider: providers[0], model: providers[0]!.models[0] });
  });

  it('returns null when adapterId does not match any provider', () => {
    const providers = [makeProvider('claude', [makeModel('sonnet')])];

    const result = resolveModel(providers, 'openai', 'gpt-5.5', undefined);

    expect(result).toBeNull();
  });

  it('resolves against providers[0] when adapterId is undefined', () => {
    const providers = [
      makeProvider('claude', [makeModel('sonnet', { isDefault: true })]),
      makeProvider('openai', [makeModel('gpt-5.5', { isDefault: true })]),
    ];

    const result = resolveModel(providers, undefined, undefined, undefined);

    expect(result).toEqual({ provider: providers[0], model: providers[0]!.models[0] });
  });
});

describe('the model a new session starts with', () => {
  const models = [makeModel('small'), makeModel('big', { isDefault: true })];
  const providers = [makeProvider('claude', models), makeProvider('codex', models)];

  it.each([
    ['the one chosen', { adapterId: 'claude', model: 'small' }, undefined, 'small'],
    ['the saved default', { adapterId: 'claude' }, 'small', 'small'],
    ['the provider’s own default', { adapterId: 'claude' }, undefined, 'big'],
    ['the one shown for a choice the provider dropped', { adapterId: 'claude', model: 'gone' }, undefined, 'big'],
    ['the one its CLI is configured for', { adapterId: 'codex' }, undefined, 'default'],
    ['the saved default over its CLI’s', { adapterId: 'codex' }, 'small', 'small'],
    ['left to the worker while its models are unknown', { adapterId: 'gemini' }, 'small', undefined],
  ])('is %s', (_name, draft, defaultModel, model) => {
    expect(newSessionSettings(draft, providers, { defaultModel }).model).toBe(model);
  });
});
