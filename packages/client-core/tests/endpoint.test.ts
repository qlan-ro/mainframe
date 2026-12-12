import { expect, it } from 'vitest';
import { acpSocketUrl } from '../src/endpoint';

it('builds the socket URL on the daemon’s scheme, with an encoded profile and an optional token', () => {
  expect(acpSocketUrl('https://daemon.test', 'local / review', 'a+b&c')).toBe(
    'wss://daemon.test/acp/local%20%2F%20review?token=a%2Bb%26c',
  );
  expect(acpSocketUrl('http://daemon.test:31415', 'local', null)).toBe('ws://daemon.test:31415/acp/local');
});
