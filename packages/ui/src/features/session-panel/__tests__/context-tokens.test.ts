import { expect, it } from 'vitest';
import { formatTokenCount } from '../context-tokens';

it('formats a token count in thousands from 1K and in millions from 1M, to a tenth that is not .0', () => {
  const counts = [0, 999, 1000, 3249, 3250, 84_400, 200_000, 999_999, 1_000_000, 1_500_000];
  expect(counts.map(formatTokenCount)).toEqual([
    '0',
    '999',
    '1K',
    '3.2K',
    '3.3K',
    '84.4K',
    '200K',
    '1000K',
    '1M',
    '1.5M',
  ]);
});
