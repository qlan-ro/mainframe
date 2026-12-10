import { expect, it } from 'vitest';
import { resolvePreviewUrl } from '../resolve-preview-url';

const urls = { a: { web: 'https://a.trycloudflare.com' }, b: { web: 'https://b.trycloudflare.com' }, stopped: {} };

it.each([
  ['a', 'https://a.trycloudflare.com'],
  ['b', 'https://b.trycloudflare.com'],
  ['stopped', null],
  [undefined, null],
])('reads the tunnel of scope %s only, though every scope runs a config of that name', (scope, resolvedUrl) => {
  expect(resolvePreviewUrl(false, 3000, 'web', scope, urls, {})).toEqual({ resolvedUrl, tunnelError: null });
});
