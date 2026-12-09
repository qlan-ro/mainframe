import { describe, it, expect } from 'vitest';
import { withSteer, wantsSteer } from '../steer';

describe('steer flag (C9)', () => {
  it('withSteer keeps the run config’s other custom data', () => {
    expect(withSteer({ custom: { other: 'kept' } })).toEqual({ custom: { other: 'kept', mainframeSteer: true } });
  });

  it('withSteer does not change the run config it was given', () => {
    const original = { custom: { other: 1 } };

    withSteer(original);

    expect(original).toEqual({ custom: { other: 1 } });
  });

  it('only a literal true counts', () => {
    expect(wantsSteer({ runConfig: { custom: { mainframeSteer: 'yes' } } })).toBe(false);
  });
});
