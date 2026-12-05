import { expect, it } from 'vitest';
import { decodeEmbedEvent, embedExternalLink, embedNavigationAllowed } from './transcript-bridge';

const document = 'http://127.0.0.1:14322/transcript.html';
const endpoint = 'https://daemon.example';

it('allows only the bundled document to navigate', () => {
  expect(embedNavigationAllowed(document, document)).toBe(true);
  for (const url of [document + '?next=1', document + '#anchor', endpoint, 'about:blank']) {
    expect(embedNavigationAllowed(document, url)).toBe(false);
  }
});

it('allows external HTTP links without credentials', () => {
  expect(embedExternalLink('https://example.com/a', document, endpoint)).toBe('https://example.com/a');
  for (const url of [
    endpoint + '/api',
    document,
    'file:///foo',
    'https://user:pass@example.com',
    'javascript:void(0)',
  ]) {
    expect(embedExternalLink(url, document, endpoint)).toBeUndefined();
  }
});

it('ignores malformed and incompatible bridge events', () => {
  expect(decodeEmbedEvent('{')).toBeUndefined();
  expect(decodeEmbedEvent('{"version":2,"type":"ready"}')).toBeUndefined();
  expect(decodeEmbedEvent('{"version":1,"type":"ready"}')).toEqual({ version: 1, type: 'ready' });
});
