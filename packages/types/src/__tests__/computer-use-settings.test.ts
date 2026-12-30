import { expect, it } from 'vitest';
import { GENERAL_DEFAULTS, GeneralConfigPatchSchema, GeneralConfigSchema } from '../settings.js';

const model = { adapterId: 'codex', model: 'quick', effort: 'low', fast: true };
const read = (computerUse?: object) => GeneralConfigSchema.parse({ ...GENERAL_DEFAULTS, computerUse }).computerUse;

it('leaves the model to each chat when a daemon or an older setting names none', () => {
  expect(read()).toEqual({ enabled: false });
  expect(read({ enabled: true })).toEqual({ enabled: true });
  expect(read({ enabled: true, model })).toEqual({ enabled: true, model });
});

it('changes the switch and the model apart, and takes the model back with null', () => {
  for (const computerUse of [{ enabled: false }, { model }, { model: null }])
    expect(GeneralConfigPatchSchema.parse({ computerUse })).toEqual({ computerUse });
  expect(GeneralConfigPatchSchema.safeParse({ computerUse: { model: { model: 'quick' } } }).success).toBe(false);
});
