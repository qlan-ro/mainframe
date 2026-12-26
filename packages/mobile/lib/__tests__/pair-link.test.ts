import { it, expect, vi } from 'vitest';
vi.mock('expo/fetch', () => ({ fetch: vi.fn() }));
import { redirectSystemPath } from '../../app/+native-intent';
import { usePairLink, parsePairLink } from '../pair-link';

it('keeps the scanned code out of navigation and pairs only with the named HTTPS origin', () => {
  const path = 'mainframe://pair?address=https%3A%2F%2Fstudio.example%3A443%2F&code=ab1234';
  expect(redirectSystemPath({ path, initial: true })).toBe('/(tabs)/settings');
  expect(usePairLink.getState().scan).toEqual({ address: 'https://studio.example', code: 'AB1234' });
});
it('reads the link that `mainframe pair` and Remote access show as a code', () => {
  expect(parsePairLink('mainframe://pair?address=https%3A%2F%2Ffoo.trycloudflare.com&code=ABCD12')).toEqual({
    address: 'https://foo.trycloudflare.com',
    code: 'ABCD12',
  });
});
it.each([
  'http://studio.example',
  'https://studio.example@other.example',
  'https://studio.example/path',
  'https://studio.example&code=abcdef',
])('rejects an unsafe or ambiguous address %s', (address) => {
  expect(parsePairLink('mainframe://pair?address=' + address + '&code=ab1234')).toBeNull();
});
