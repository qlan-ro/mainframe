import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { externalAddress } from './external';

it('opens the kinds of address the Tauri window opens', () => {
  const file = resolve(import.meta.dirname, '../../../app-tauri/src-tauri/capabilities/main.json');
  const { permissions } = JSON.parse(readFileSync(file, 'utf8')) as {
    permissions: (string | { identifier: string; allow: { url: string }[] })[];
  };
  const opener = permissions.find((each) => typeof each === 'object' && each.identifier === 'opener:allow-open-url');
  const patterns = (opener as { allow: { url: string }[] }).allow.map(({ url }) => url);
  expect(patterns.length).toBeGreaterThan(10);
  for (const pattern of patterns) {
    const address = pattern.replace('[?]', '?').replace('*', 'example.test/x');
    expect(externalAddress(address), address).toBe(address);
  }
});

it.each([
  'file:///etc/passwd',
  'FILE:///etc/passwd',
  'javascript:alert(1)',
  'tauri://localhost/index.html',
  'mainframe://invite#x',
  'x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles',
  'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone&x',
  'slack:open',
  'smb://server/share',
  'httpsx://example.test',
  '/Applications/Calculator.app',
  '',
])('does not open %s', (address) => {
  expect(externalAddress(address)).toBeNull();
});
