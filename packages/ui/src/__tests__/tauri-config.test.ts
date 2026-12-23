/** The desktop shell's config, which lives in the sibling `app-tauri` package, and the renderer build it loads. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import viteConfig from '../../vite.config';
import { LOOPBACK_HOSTS } from '../features/daemon/endpoint-policy';

const tauri = (file: string) =>
  JSON.parse(readFileSync(resolve(__dirname, '../../../app-tauri/src-tauri', file), 'utf8'));

it('injects window.__TAURI__, which widens the IPC attack surface, only in the dev overlay', () => {
  expect(tauri('tauri.conf.json').app.withGlobalTauri).toBe(false);
  expect(tauri('tauri.dev.conf.json').app.withGlobalTauri).toBe(true);
});

it('lets the webview reach every loopback host the app pairs with, on any port', () => {
  const { csp } = tauri('tauri.conf.json').app.security;
  expect(LOOPBACK_HOSTS).toEqual(expect.arrayContaining(['127.0.0.1', 'localhost']));
  for (const host of LOOPBACK_HOSTS) {
    for (const scheme of ['http', 'ws']) expect(csp).toContain(`${scheme}://${host}:*`);
  }
});

it('builds the renderer with relative asset paths, for a target the packaged webview supports', () => {
  const config = viteConfig({ mode: 'production', command: 'build' });
  expect(config).toMatchObject({ base: './', build: { target: 'es2020' } });
});

// As a bare string the permission has no URL scope, and the opener plugin then rejects every link.
it('scopes the opener to web pages and to the app schemes that markdown links', () => {
  const { permissions } = tauri('capabilities/main.json') as {
    permissions: (string | { identifier: string; allow?: { url?: string }[] })[];
  };
  const opener = permissions.find((entry) => typeof entry === 'object' && entry.identifier === 'opener:allow-open-url');
  const schemes = ['http', 'https', 'slack', 'vscode', 'cursor', 'zed', 'figma', 'linear', 'notion'];
  expect(opener).toMatchObject({ allow: expect.arrayContaining(schemes.map((scheme) => ({ url: `${scheme}://*` }))) });
});

it('lets the voice panel open the microphone settings, and no other settings page', () => {
  const { permissions } = tauri('capabilities/main.json') as {
    permissions: (string | { identifier: string; allow?: { url?: string }[] })[];
  };
  const urls = permissions.flatMap((entry) =>
    typeof entry === 'object' ? (entry.allow ?? []).map(({ url }) => url) : [],
  );
  expect(urls.filter((url) => url?.startsWith('x-apple.systempreferences'))).toEqual([
    'x-apple.systempreferences:com.apple.preference.security[?]Privacy_Microphone',
  ]);
});
