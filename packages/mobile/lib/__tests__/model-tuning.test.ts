import { describe, it, expect } from 'vitest';
import type { AdapterModel, ProviderConfig } from '@qlan-ro/mainframe-types';
import { visibleFeatures, effectiveFeature, displayEffort } from '../model-tuning';

function makeModel(overrides: Partial<AdapterModel> = {}): AdapterModel {
  return {
    id: 'model-1',
    label: 'Model 1',
    ...overrides,
  };
}

describe('visibleFeatures', () => {
  it('returns fast and adaptiveThinking, in canonical order, for a model supporting only those two', () => {
    const model = makeModel({ supportsFast: true, supportsUltracode: false, supportsAdaptiveThinking: true });

    expect(visibleFeatures(model)).toEqual([
      { key: 'fast', label: 'Fast mode', note: 'Faster output; may draw on usage credits' },
      { key: 'adaptiveThinking', label: 'Adaptive thinking', note: 'Claude decides when and how much to think' },
    ]);
  });

  it('returns an empty array for a model supporting no tunable features', () => {
    const model = makeModel({ supportsFast: false, supportsUltracode: false, supportsAdaptiveThinking: false });

    expect(visibleFeatures(model)).toEqual([]);
  });
});

describe('effectiveFeature', () => {
  it('prefers the chat override over the provider default', () => {
    const chat = { fast: false };
    const provider: ProviderConfig = { defaultFast: 'true' };

    expect(effectiveFeature(chat, provider, 'fast')).toBe(false);
  });

  it('falls back to the provider default when the chat value is null', () => {
    const chat = { ultracode: null };
    const provider: ProviderConfig = { defaultUltracode: 'true' };

    expect(effectiveFeature(chat, provider, 'ultracode')).toBe(true);
  });

  it('returns false when neither the chat nor the provider set a value', () => {
    const chat = {};

    expect(effectiveFeature(chat, undefined, 'adaptiveThinking')).toBe(false);
  });
});

describe('displayEffort', () => {
  it('locks to xhigh when ultracode is effectively on and the model supports ultracode', () => {
    const chat = { ultracode: true, effort: 'low' as const };
    const model = makeModel({ supportsUltracode: true, supportedEfforts: ['low', 'medium', 'xhigh'] });

    expect(displayEffort(chat, model)).toEqual({ value: 'xhigh', locked: true });
  });

  it('falls through to the normal path when ultracode is on but the model does not support ultracode', () => {
    const chat = { ultracode: true, effort: 'medium' as const };
    const model = makeModel({ supportsUltracode: false, supportedEfforts: ['low', 'medium', 'high'] });

    expect(displayEffort(chat, model)).toEqual({ value: 'medium', locked: false });
  });

  it('respects chat.effort when the model supports it', () => {
    const chat = { effort: 'high' as const };
    const model = makeModel({ supportedEfforts: ['low', 'medium', 'high'] });

    expect(displayEffort(chat, model)).toEqual({ value: 'high', locked: false });
  });

  it('falls back to provider.defaultEffort when chat.effort is unset', () => {
    const chat = {};
    const model = makeModel({ supportedEfforts: ['low', 'medium', 'high'], defaultEffort: 'low' });
    const provider: ProviderConfig = { defaultEffort: 'high' };

    expect(displayEffort(chat, model, provider)).toEqual({ value: 'high', locked: false });
  });

  it('puts the CLI configuration between the provider setting and the model default', () => {
    const model = makeModel({ supportedEfforts: ['low', 'medium', 'high'], defaultEffort: 'low' });

    expect(displayEffort({}, model, { configuredEffort: 'high' }).value).toBe('high');
    expect(displayEffort({}, model, { defaultEffort: 'medium', configuredEffort: 'high' }).value).toBe('medium');
    expect(displayEffort({}, model, { configuredEffort: 'unknown' }).value).toBeNull();
    expect(displayEffort({ effort: 'medium' }, model, { configuredEffort: 'unknown' }).value).toBe('medium');
  });

  it('shows nothing while the live session cannot tell, whatever the chat chose', () => {
    const model = makeModel({ supportsUltracode: true, supportedEfforts: ['low', 'xhigh'] });

    expect(displayEffort({ sessionEffort: null, effort: 'low' }, model)).toEqual({ value: null, locked: false });
    expect(displayEffort({ sessionEffort: null, ultracode: true }, model)).toEqual({ value: null, locked: true });
  });

  it('falls back to model.defaultEffort when neither chat.effort nor provider.defaultEffort is set', () => {
    const chat = {};
    const model = makeModel({ supportedEfforts: ['low', 'medium', 'high'], defaultEffort: 'low' });

    expect(displayEffort(chat, model, undefined)).toEqual({ value: 'low', locked: false });
  });

  it("falls back to 'medium' when no effort is set anywhere", () => {
    const chat = {};
    const model = makeModel({ supportedEfforts: ['low', 'medium', 'high'] });

    expect(displayEffort(chat, model, undefined)).toEqual({ value: 'medium', locked: false });
  });

  it('clamps an unsupported requested effort down to the supported default', () => {
    const chat = { effort: 'max' as const };
    const model = makeModel({ supportedEfforts: ['low', 'medium', 'high'], defaultEffort: 'medium' });

    expect(displayEffort(chat, model)).toEqual({ value: 'medium', locked: false });
  });
});
