import { expect, it, vi } from 'vitest';
import { httpsOrigin } from '../cloud/https';

vi.mock('expo/fetch', () => ({ fetch: () => Promise.reject(new Error('no network in this test')) }));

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
