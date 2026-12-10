/** A published artifact, from the daemon's event to the workspace tabs that show it. */
import { beforeEach, expect, it, vi } from 'vitest';

const { socket, prepare } = vi.hoisted(() => ({
  socket: { publish: (_event: { type: string; url?: string }) => {} },
  prepare: vi.fn(),
}));
vi.mock('@/lib/daemon/ws-client', () => ({
  daemonWs: { onEvent: (listener: typeof socket.publish) => ((socket.publish = listener), () => {}) },
}));
vi.mock('@/lib/api/artifacts', () => ({ prepareArtifactPreview: prepare }));
vi.mock('@/lib/api/http', () => ({ apiBase: () => 'http://127.0.0.1:31415' }));

import { useLayoutStore } from '@/store/layout';
import { installArtifactPublishSubscriber } from '../artifact-publish-subscriber';

const ARTIFACT = 'https://claude.ai/artifact/abc';
const path = (version: string) => `/api/artifact-preview/${version}/index`;
const preview = (version: string) => `http://127.0.0.1:31415${path(version)}`;

/** Opens one tab per preview, publishes `event`, and returns where the tabs are now. */
async function publish(versions: string[], event: { type: string; url?: string }) {
  const tabs = versions.map((version) => ({ id: version, kind: 'url', url: preview(version), title: 'Old' }) as const);
  useLayoutStore.setState({ run: { dir: 'v', flex: [1], panes: [{ id: 'pane', tabs, active: null }] } });
  installArtifactPublishSubscriber();
  socket.publish(event);
  await new Promise((resolve) => setTimeout(resolve));
  return useLayoutStore.getState().run!.panes[0]!.tabs.map(({ url, title }) => [url, title]);
}

beforeEach(() => {
  prepare.mockReset().mockResolvedValue({ status: 'ready', path: path('abc/2'), title: 'Coffee' });
});

it('moves a tab that shows the published artifact to its new version', async () => {
  expect(await publish(['abc/1', 'other/1'], { type: 'artifact.published', url: ARTIFACT })).toEqual([
    [preview('abc/2'), 'Coffee'],
    [preview('other/1'), 'Old'],
  ]);
  expect(prepare).toHaveBeenCalledWith(ARTIFACT);
});

it('leaves a tab that is already on that version, or that has no new preview', async () => {
  const event = { type: 'artifact.published', url: ARTIFACT };
  expect(await publish(['abc/2'], event)).toEqual([[preview('abc/2'), 'Old']]);
  prepare.mockResolvedValue({ status: 'unsupported' });
  expect(await publish(['abc/1'], event)).toEqual([[preview('abc/1'), 'Old']]);
  prepare.mockRejectedValue(new Error('offline'));
  expect(await publish(['abc/1'], event)).toEqual([[preview('abc/1'), 'Old']]);
});

it('downloads nothing unless a tab shows the published artifact', async () => {
  for (const [name, open, event] of [
    ['an artifact no tab shows', 'other/1', { type: 'artifact.published', url: ARTIFACT }],
    ['another event', 'abc/1', { type: 'provider.quota.updated', url: ARTIFACT }],
    ['another host', 'abc/1', { type: 'artifact.published', url: 'https://evil.example/artifact/abc' }],
    ['a longer URL', 'abc/1', { type: 'artifact.published', url: `${ARTIFACT}.evil.example/abc` }],
    ['a URL without an id', '', { type: 'artifact.published', url: 'https://claude.ai/artifact/' }],
    ['no URL', 'abc/1', { type: 'artifact.published' }],
  ] as const) {
    await publish([open], event);
    expect(prepare, name).not.toHaveBeenCalled();
  }
});
