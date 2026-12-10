/** What a tuning request changes, and whether that is worth a warning: the cases no control can show (#288). */
import { expect, it } from 'vitest';
import type { AdapterModel, Chat } from '@qlan-ro/mainframe-types';
import {
  resolveTuningChange,
  shouldWarnTuningChange,
  type TuningChangeRequest,
  type TuningWarningContext,
} from '../tuning-warning';
import { formatApproxTokens } from '../tuning-warning-copy';

const SONNET: AdapterModel = { id: 'sonnet', label: 'Sonnet', supportedEfforts: ['high', 'max'] };
const INHERITS_LOW = { chat: {} as Chat, providerDefaults: { defaultEffort: 'low' } } as const;

it.each<[string, Partial<TuningWarningContext>, TuningChangeRequest, string | null, boolean]>([
  ['an unknown current model still warns', { chat: {} as Chat }, { kind: 'model', to: 'opus' }, null, true],
  [
    'an inherited effort is the one being left',
    { ...INHERITS_LOW, model: { ...SONNET, supportedEfforts: ['low', 'max'] } },
    { kind: 'effort', to: 'low' },
    'low',
    false,
  ],
  [
    'an inherited effort the model lacks counts as the level on screen',
    { ...INHERITS_LOW, model: SONNET },
    { kind: 'effort', to: 'high' },
    'high',
    false,
  ],
])('%s', (_case, ctx, request, from, warns) => {
  const context = { model: null, providerDefaults: undefined, hasMessages: true, contextTokens: null, ...ctx };
  const change = resolveTuningChange(context as TuningWarningContext, request)!;

  expect(change).toEqual({ ...request, from });
  expect(shouldWarnTuningChange({ change, hasMessages: true, suppressed: false })).toBe(warns);
});

it('a request with no chat changes nothing', () => {
  const ctx = { chat: null, model: SONNET, providerDefaults: undefined, hasMessages: true, contextTokens: null };
  expect(resolveTuningChange(ctx, { kind: 'model', to: 'opus' })).toBeNull();
});

it.each([
  [48_000, '~48k'],
  [1_500, '~2k'],
  [640, '~640'],
  [0, null],
  [null, null],
])('%s tokens read as %s', (tokens, expected) => {
  expect(formatApproxTokens(tokens)).toBe(expected);
});
