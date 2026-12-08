import { expect, it } from 'vitest';
import { acpSocketUrl } from '../src/endpoint';

it('builds a secure socket URL with an encoded profile and token query', () => {
  const url = new URL(acpSocketUrl('https://daemon.test', 'local / review', 'a+b&c'));
  expect(url.protocol).toBe('wss:');
  expect(url.pathname).toBe('/acp/local%20%2F%20review');
  expect(url.searchParams.get('token')).toBe('a+b&c');
});

it('omits the query for an unauthenticated connection', () => {
  expect(acpSocketUrl('http://daemon.test:31415', 'local', null)).toBe('ws://daemon.test:31415/acp/local');
});
