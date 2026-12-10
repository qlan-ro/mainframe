import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

const { daemon, prepare, emit, toast, openExternal, platform } = vi.hoisted(() => ({
  daemon: { kind: 'local' },
  prepare: vi.fn(),
  emit: vi.fn(),
  toast: vi.fn(),
  openExternal: vi.fn(() => Promise.resolve()),
  platform: vi.fn(),
}));
vi.mock('@/lib/api/artifacts', () => ({ prepareArtifactPreview: prepare }));
vi.mock('@/lib/api/http', () => ({ apiBase: () => 'http://127.0.0.1:31415' }));
vi.mock('@/lib/daemon/active-daemon', () => ({ getActiveDaemon: () => daemon }));
vi.mock('@/lib/host', () => ({ useHost: () => ({ app: { platform }, shell: { openExternal } }) }));
vi.mock('@/lib/toast', () => ({ mfToast: { info: toast } }));
vi.mock('@/store/surface-intents', () => ({ emitSurfaceIntent: emit }));

import { useOpenArtifact } from '../use-open-artifact';

const URL = 'https://claude.ai/artifact/V1LAdjrXoKC7jVLpHnV1D2';
const READY = { status: 'ready', path: '/api/artifact-preview/V1/179/index', title: 'Coffee Pricing' };
const PREVIEW = `http://127.0.0.1:31415${READY.path}`;

interface Case {
  daemon?: string;
  platform?: string;
  download?: () => Promise<unknown>;
  tab?: object;
  browser?: string;
  note?: string;
}

it.each<[string, Case]>([
  ['in a tab named after it', { tab: { type: 'open-url-tab', url: PREVIEW, title: 'Coffee Pricing' } }],
  ['as a browser tab on a host with no webview', { platform: 'browser', browser: PREVIEW }],
  [
    'on claude.ai when it is a Docs or Dashboard artifact, and says why',
    { download: async () => ({ status: 'unsupported' }), browser: URL, note: 'can’t show this kind of artifact' },
  ],
  [
    'on claude.ai when the download fails, and says so',
    { download: () => Promise.reject(new Error('offline')), browser: URL, note: 'couldn’t load this artifact' },
  ],
  ['on claude.ai without a download from a remote daemon', { daemon: 'remote', browser: URL }],
])('opens an artifact %s', async (_case, { tab, browser, note, ...given }) => {
  vi.clearAllMocks();
  daemon.kind = given.daemon ?? 'local';
  platform.mockResolvedValue(given.platform ?? 'darwin');
  prepare.mockImplementation(given.download ?? (async () => READY));
  const { result } = renderHook(() => useOpenArtifact());

  let opened!: Promise<void>;
  act(() => void (opened = result.current.open(URL)));
  expect(result.current.opening).toBe(daemon.kind === 'local');
  expect(prepare.mock.calls).toEqual(daemon.kind === 'local' ? [[URL]] : []);
  await act(() => opened);
  expect(result.current.opening).toBe(false);

  expect(emit.mock.calls).toEqual(tab ? [[tab]] : []);
  expect(openExternal.mock.calls).toEqual(browser ? [[browser]] : []);
  expect(toast.mock.calls).toEqual(note ? [[expect.stringContaining(note)]] : []);
});
