import { expect, it } from 'vitest';
import { checkTokens, hasRawColour } from '../../scripts/check-tokens.mjs';

it('keeps mobile colour usage and generated palettes tied to desktop CSS', () => {
  expect(checkTokens()).toEqual([]);
});

it('rejects raw colours in expressions, later properties and utility classes', () => {
  const file = 'components/chat/tools/shared.tsx';
  for (const sample of [
    'rgba(${0},0,0,.5)',
    "on ? token : 'white'",
    "const color = 'rebeccapurple'",
    "color: 'transparent', borderColor: 'red'",
    'placeholder-white',
    'divide-zinc-500',
    'outline-black',
    'caret-red-500',
    'decoration-white',
    'ring-offset-black',
  ]) {
    expect(hasRawColour(sample, file), sample).toBe(true);
  }
  expect(hasRawColour("tone === 'red'", file)).toBe(false);
});
