import { beforeEach, expect, it, vi } from 'vitest';
import type { AdapterInfo } from '@qlan-ro/mainframe-types';
import { chatControllerRegistry } from '@/features/sessions/runtime/chat-controller-registry';
import { getAdapters } from '@/lib/api/adapters';
import { resetAdapters, seedAdapters, useAdaptersStore } from '@/store/adapters';
import { seedAdaptersFor } from '@/store/adapters-seed';
import { useLayoutStore } from '@/store/layout';
import { killAndDisposeCachedTerminals } from '@/store/terminal-cleanup';
import { getAcpFacadeClient } from '../acp-clients';
import { disposeDaemonSession } from '../dispose-daemon-session';
import { daemonWs } from '../ws-client';

vi.mock('../ws-client', () => ({ daemonWs: { disconnect: vi.fn() } }));
vi.mock('@/features/sessions/runtime/chat-controller-registry', () => ({
  chatControllerRegistry: { disposeAll: vi.fn() },
}));
vi.mock('@/store/terminal-cleanup', () => ({ killAndDisposeCachedTerminals: vi.fn() }));
vi.mock('@/lib/api/adapters', () => ({ getAdapters: vi.fn() }));

const claude: AdapterInfo = {
  id: 'claude',
  name: 'Claude',
  description: '',
  installed: true,
  models: [],
  modelsRevision: 1,
  catalogSource: 'fallback',
  capabilities: { planMode: true },
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  resetAdapters();
});

it.each([
  ['every teardown works', undefined],
  ['the socket fails to close', daemonWs.disconnect],
  ['the chats fail to close', chatControllerRegistry.disposeAll],
])('closes the socket and the chats, and no terminal, when %s', (_name, broken) => {
  if (broken) {
    vi.mocked(broken).mockImplementation(() => {
      throw new Error('already gone');
    });
  }
  const tabs = [
    { id: 'term-1', kind: 'terminal' as const, title: 'zsh' },
    { id: 'file-1', kind: 'code' as const, title: 'a.ts' },
  ];
  useLayoutStore.setState({ run: { dir: 'v', flex: [1], panes: [{ id: 'pane-1', tabs, active: 'term-1' }] } });

  disposeDaemonSession();
  expect(daemonWs.disconnect).toHaveBeenCalledTimes(1);
  expect(chatControllerRegistry.disposeAll).toHaveBeenCalledTimes(1);
  expect(killAndDisposeCachedTerminals).not.toHaveBeenCalled();
  expect(useLayoutStore.getState().run?.panes[0]?.tabs).toEqual(tabs);
});

it('leaves neither the old daemon’s adapters, nor a late seed of them, nor its ACP clients', async () => {
  let answerSeed!: (adapters: AdapterInfo[]) => void;
  vi.mocked(getAdapters).mockReturnValue(new Promise((resolve) => (answerSeed = resolve)));
  seedAdapters([claude]);
  seedAdaptersFor(31415);
  expect(getAdapters).toHaveBeenCalledTimes(1);
  expect(Object.keys(useAdaptersStore.getState().byId)).toEqual(['claude']);
  const client = getAcpFacadeClient('claude');

  disposeDaemonSession();
  expect(useAdaptersStore.getState().byId).toEqual({});
  answerSeed([claude]);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(useAdaptersStore.getState().byId).toEqual({});
  // Keying by daemon id alone would still find it after a switch back to the same daemon.
  expect(getAcpFacadeClient('claude')).not.toBe(client);
});
