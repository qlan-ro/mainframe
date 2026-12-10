import { expect, it } from 'vitest';
import { urlTabId, urlTabTitle } from '../url-tab-id';

it('urlTabId is a valid webview label, unique per call for the same URL (AC16)', () => {
  const url = 'http://localhost:5173/a/b?q=1#frag';
  expect(urlTabId(url)).toMatch(/^[A-Za-z0-9_-]+$/);
  expect(urlTabId(url)).not.toBe(urlTabId(url));
});

it('urlTabTitle is the host, with its port only when that is not the scheme’s default', () => {
  expect(urlTabTitle('http://localhost:5173/a?q=1')).toBe('localhost:5173');
  expect(urlTabTitle('https://example.com/x')).toBe('example.com');
});
