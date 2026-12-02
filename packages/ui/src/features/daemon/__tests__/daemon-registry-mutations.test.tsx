import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { DaemonMeta, DaemonTarget } from '@qlan-ro/mainframe-types';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import { setHostForTesting, resetHostForTesting } from '@/lib/host';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { ActiveDaemonProvider } from '../active-daemon-context';
import { useDaemonRegistry } from '../use-daemon-registry';

vi.mock('@/lib/daemon/dispose-daemon-session', () => ({
  disposeDaemonSession: vi.fn(),
}));
vi.mock('@/lib/lsp', () => ({
  rebindLspToActiveDaemon: vi.fn(() => Promise.resolve()),
  initLspPort: vi.fn(() => Promise.resolve()),
  lspClientManager: {},
  getLspLanguage: vi.fn(() => null),
  hasLspSupport: vi.fn(() => false),
  initAutoConnect: vi.fn(() => () => undefined),
}));
vi.mock('@/lib/daemon/ws-client', () => ({
  daemonWs: {
    setPort: vi.fn(),
    connect: vi.fn(),
    disconnect: vi.fn(),
    onEvent: vi.fn(() => () => {}),
    subscribe: vi.fn(),
    send: vi.fn(),
  },
}));

const TEST_PORT = 31415;

const REMOTE_STUDIO: DaemonMeta = {
  id: 'studio',
  kind: 'remote',
  label: 'Studio Mac',
  host: 'studio.example.com:443',
};

const REMOTE_LOOPBACK: DaemonMeta = {
  id: 'loopback',
  kind: 'remote',
  label: 'QA daemon',
  host: '127.0.0.1:31500',
  scheme: 'http',
};

const LOCAL_TARGET: DaemonTarget = {
  id: 'local',
  kind: 'local',
  label: 'This Mac',
  baseUrl: `http://127.0.0.1:${TEST_PORT}`,
  token: null,
};

function Wrapper({ children }: { children: ReactNode }) {
  return (
    <DaemonPortProvider port={TEST_PORT}>
      <ActiveDaemonProvider initialTarget={LOCAL_TARGET}>{children}</ActiveDaemonProvider>
    </DaemonPortProvider>
  );
}

const originalTarget = getActiveDaemon();
let fakeHost: FakeHostBridge;

beforeEach(async () => {
  setActiveDaemon(LOCAL_TARGET);
  fakeHost = new FakeHostBridge();
  await fakeHost.daemons.upsert(REMOTE_STUDIO);
  setHostForTesting(fakeHost);
});

afterEach(() => {
  setActiveDaemon(originalTarget);
  resetHostForTesting();
  vi.clearAllMocks();
});

it('keeps a removed daemon absent after a failed reload and a stale list response', async () => {
  const { result } = renderHook(() => useDaemonRegistry(), { wrapper: Wrapper });
  await act(async () => {});
  let finishList!: (entries: DaemonMeta[]) => void;
  vi.spyOn(fakeHost.daemons, 'list')
    .mockReturnValueOnce(
      new Promise((resolve) => {
        finishList = resolve;
      }),
    )
    .mockRejectedValueOnce(new Error('List unavailable'));

  await act(async () => {
    const stale = result.current.reload();
    await result.current.remove(REMOTE_STUDIO.id);
    finishList([REMOTE_STUDIO]);
    await stale;
  });

  expect(result.current.daemons.map(({ id }) => id)).toEqual(['local']);
});

it('switches to a newly paired daemon when a newer reload fails', async () => {
  const { result } = renderHook(() => useDaemonRegistry(), { wrapper: Wrapper });
  await act(async () => {});
  const { add, reload, switchTo } = result.current;
  const list = fakeHost.daemons.list.bind(fakeHost.daemons);
  vi.spyOn(fakeHost.daemons, 'list')
    .mockImplementationOnce(async () => {
      await reload();
      return list();
    })
    .mockRejectedValueOnce(new Error('List unavailable'));

  await act(async () => {
    await add(REMOTE_LOOPBACK, 'loopback-token');
    await switchTo(REMOTE_LOOPBACK.id);
  });

  expect(result.current.activeId).toBe(REMOTE_LOOPBACK.id);
});
