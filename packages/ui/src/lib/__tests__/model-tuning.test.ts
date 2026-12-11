import { expect, it } from 'vitest';
import type { AdapterModel } from '@qlan-ro/mainframe-types';
import { displayEffort, effortOptions, visibleFeatures } from '../model-tuning.js';

const model = (capabilities: Partial<AdapterModel>): AdapterModel => ({ id: 'm', label: 'M', ...capabilities });

it('offers only the efforts and features the model advertises, with labels', () => {
  const efforts = effortOptions(model({ supportedEfforts: ['low', 'xhigh', 'max', 'ultra'] }));
  expect(efforts.map(({ id, label }) => [id, label])).toEqual([
    ['low', 'Low'],
    ['xhigh', 'Extra-high'],
    ['max', 'Maximum'],
    ['ultra', 'Ultra'],
  ]);
  expect(efforts.every(({ description }) => description.length > 0)).toBe(true);
  expect(visibleFeatures(model({ supportsFast: true })).map(({ key }) => key)).toEqual(['fast']);
});

it.each<[string, ...Parameters<typeof displayEffort>, ReturnType<typeof displayEffort>]>([
  [
    'ultracode locks to xhigh',
    { effort: 'low', ultracode: true },
    model({ supportedEfforts: ['low', 'xhigh'], supportsUltracode: true }),
    undefined,
    { value: 'xhigh', locked: true },
  ],
  [
    'the chat’s own effort without ultracode',
    { effort: 'low' },
    model({ supportedEfforts: ['low', 'xhigh'], supportsUltracode: true }),
    undefined,
    { value: 'low', locked: false },
  ],
  [
    'ultracode is ignored on a model without it',
    { effort: 'low', ultracode: true },
    model({ supportedEfforts: ['low', 'high'] }),
    undefined,
    { value: 'low', locked: false },
  ],
  [
    'an unsupported provider default falls back to the model default',
    {},
    model({ supportedEfforts: ['low', 'medium', 'high'], defaultEffort: 'medium' }),
    { defaultEffort: 'xhigh' },
    { value: 'medium', locked: false },
  ],
  [
    'with no model default, the highest supported level below the request',
    {},
    model({ supportedEfforts: ['low', 'medium', 'high', 'max'] }),
    { defaultEffort: 'xhigh' },
    { value: 'high', locked: false },
  ],
  [
    'the CLI configuration before the model default',
    {},
    model({ supportedEfforts: ['low', 'medium', 'high'], defaultEffort: 'low' }),
    { configuredEffort: 'high' },
    { value: 'high', locked: false },
  ],
  [
    'the provider default before the CLI configuration',
    {},
    model({ supportedEfforts: ['low', 'medium', 'high'], defaultEffort: 'low' }),
    { defaultEffort: 'medium', configuredEffort: 'high' },
    { value: 'medium', locked: false },
  ],
  [
    'nothing rather than the model default while the CLI configuration is unknown',
    {},
    model({ supportedEfforts: ['low', 'medium', 'high'], defaultEffort: 'low' }),
    { configuredEffort: 'unknown' },
    { value: null, locked: false },
  ],
  [
    'the live session’s effort before anything chosen or configured since',
    { effort: 'low', sessionEffort: 'high' },
    model({ supportedEfforts: ['low', 'medium', 'high'], supportsUltracode: true }),
    { defaultEffort: 'medium', defaultUltracode: 'true' },
    { value: 'high', locked: true },
  ],
  [
    'nothing while the live session cannot tell what it runs at',
    { sessionEffort: null },
    model({ supportedEfforts: ['low', 'medium', 'high'], defaultEffort: 'low' }),
    { defaultEffort: 'medium' },
    { value: null, locked: false },
  ],
  [
    'nothing for such a session whatever the chat chose, still locked by ultracode',
    { sessionEffort: null, effort: 'low', ultracode: true },
    model({ supportedEfforts: ['low', 'xhigh'], supportsUltracode: true }),
    undefined,
    { value: null, locked: true },
  ],
  [
    'ultra downgrades to the highest supported level',
    { effort: 'ultra' },
    model({ supportedEfforts: ['low', 'medium', 'high', 'max'] }),
    undefined,
    { value: 'max', locked: false },
  ],
])('displays the effort that will run: %s', (_name, chat, shown, provider, expected) => {
  expect(displayEffort(chat, shown, provider)).toEqual(expected);
});
