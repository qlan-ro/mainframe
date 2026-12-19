import { expect, it, vi } from 'vitest';
import { httpsOrigin } from '../cloud/https';
import { botOrigin } from '../shared-bots/endpoint';

vi.mock('expo/fetch', () => ({ fetch: () => Promise.reject(new Error('no network in this test')) }));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'id' }));

it.each([
  ['https origin', 'https://cloud.example/path', 'https://cloud.example'],
  ['plain http', 'http://cloud.example', null],
  ['loopback http', 'http://127.0.0.1:8787', null],
  ['embedded credentials', 'https://user:pw@cloud.example', null],
  ['missing', undefined, null],
  ['not a URL', 'cloud.example', null],
])('accepts only a trusted HTTPS Cloud address: %s', (_name, value, expected) => {
  expect(httpsOrigin(value)).toBe(expected);
});

it('derives the bot host from the hex-encoded bot ID under the configured worker domain', () => {
  expect(botOrigin('atlas', 'bots.example')).toBe('https://bot-61746c6173.bots.example');
  for (const domain of [undefined, '', 'localhost', 'evil.example/path', 'bots.example:8080'])
    expect(() => botOrigin('atlas', domain)).toThrow('Shared bots are unavailable in this build.');
  expect(() => botOrigin('x'.repeat(40), 'bots.example')).toThrow('invalid ID');
});
