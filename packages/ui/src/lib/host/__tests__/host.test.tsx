import { renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { isTauriRuntime } from '../detect';
import { FakeHostBridge } from '../fake-adapter';
import { getHost, HostProvider, resetHostForTesting, useHost } from '../index';

afterEach(() => {
  resetHostForTesting();
  vi.unstubAllGlobals();
  delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  delete (window as { __mfPreviewWebview?: unknown }).__mfPreviewWebview;
});

// Tauri injects its internals into preview webviews too. A Mainframe UI previewed there must not
// take itself for the app, or it waits forever for a daemon port the preview may not ask for.
it.each([
  ['a plain browser', {}, false],
  ['the app webview', { __TAURI_INTERNALS__: {} }, true],
  ['a preview webview', { __TAURI_INTERNALS__: {}, __mfPreviewWebview: true }, false],
  ['a preview webview whose flag is falsy', { __TAURI_INTERNALS__: {}, __mfPreviewWebview: false }, false],
])('detects the Tauri app in %s: %s', (_name, globals, isTauri) => {
  Object.assign(window, globals);
  expect(isTauriRuntime()).toBe(isTauri);
});

it('shares one browser host with every reader outside Tauri', () => {
  const host = getHost();
  expect(host).toBeInstanceOf(FakeHostBridge);
  expect(getHost()).toBe(host);
  expect(renderHook(useHost, { wrapper: HostProvider }).result.current).toBe(host);
});
