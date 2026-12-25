/** Terminals run on this Mac: a worker switch leaves them running, and their tab usable once the person is back. */
import { useEffect, useMemo } from 'react';
import {
  AssistantRuntimeProvider,
  useAui,
  useExternalStoreRuntime,
  useRemoteThreadListRuntime,
} from '@assistant-ui/react';
import type { ThreadMessage } from '@assistant-ui/react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { TerminalHandlers } from '@qlan-ro/mainframe-types';
import { host, LOCAL, network } from '@/features/settings/panes/account/__tests__/account-harness';
import { ConnectionStatusProvider } from '@/app/ConnectionStatusContext';
import { SidebarProvider } from '@/components/ui/sidebar';
import { TooltipProvider } from '@/components/ui/tooltip';
import { ActiveDaemonProvider, useActiveDaemon } from '@/features/daemon/active-daemon-context';
import { useDaemonRegistry } from '@/features/daemon/use-daemon-registry';
import { endOpening } from '@/features/sessions/navigation-turn';
import { useOpenSession } from '@/features/sessions/open-session';
import { makeChatsRemoteAdapter } from '@/features/sessions/runtime/chats-remote-adapter';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { resetSessionListLoadState } from '@/features/sessions/runtime/list-load-state';
import { useWorkerIndex } from '@/features/sessions/runtime/use-worker-index';
import { useActiveIdentity } from '@/features/sessions/use-active-identity';
import { useSessionListRouter } from '@/features/sessions/ws/use-session-list-router';
import { cache, disposeCachedTerminal, getCachedTerminal } from '@/features/terminal/terminal-cache-lifecycle';
import { WorkspaceSurface } from '@/layout/surfaces/WorkspaceSurface';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { activeLaunchScope } from '@/lib/launch-scope';
import { setSessionNavigator } from '@/lib/session-nav';
import { useActiveBasesStore } from '@/store/active-bases-store';
import { useLastSessionStore } from '@/store/last-session';
import { useLayoutStore } from '@/store/layout';
import { resetProjectsStore } from '@/store/projects';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { subscribeToTerminalIntents } from '@/store/terminal-intent-subscriber';

vi.mock('@xterm/xterm/css/xterm.css', () => ({}));
// The account harness replaces it.
const { useOpenNewThreadDraft } = await vi.importActual<
  typeof import('@/features/sessions/new-thread/use-open-new-thread-draft')
>('@/features/sessions/new-thread/use-open-new-thread-draft');

const chat = (id: string, projectId: string) => ({
  id,
  projectId,
  adapterId: 'claude',
  title: id,
  status: 'active',
  displayStatus: 'idle',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
});
/** What each worker has: this Mac two sessions of one project, Studio one. */
const WORKERS: Record<string, { project: object; chats: ReturnType<typeof chat>[] }> = {
  '127.0.0.1': {
    project: { id: 'shop', name: 'Shop', path: '/repos/shop' },
    chats: [chat('s', 'shop'), chat('t', 'shop')],
  },
  'studio.example.com': {
    project: { id: 'site', name: 'Site', path: '/srv/site' },
    chats: [chat('far', 'site')],
  },
};
function answer(url: string) {
  const { hostname, pathname } = new URL(url);
  const { project, chats } = WORKERS[hostname]!;
  const ok = (data: unknown) => Response.json({ success: true, data });
  if (pathname === '/api/projects') return ok([project]);
  if (pathname === '/api/chats') return ok(chats);
  if (pathname === '/api/adapters') return ok([{ id: 'claude', name: 'Claude', installed: true, models: [] }]);
  if (pathname.endsWith('/launch/status')) return ok({ statuses: {}, tunnelUrls: {}, effectivePath: '/repos/shop' });
  const one = chats.find(({ id }) => pathname === `/api/chats/${id}`);
  return one ? ok(one) : ok([]);
}

/** The Mac's PTYs, as the desktop shell hands them out: `kill` ends the shell and all that runs in it. */
interface Pty {
  id: string;
  typed: string;
  alive: boolean;
  handlers: TerminalHandlers;
}
let ptys: Pty[];

const useThreadRuntime = () =>
  useExternalStoreRuntime<ThreadMessage>({ isRunning: false, messages: [], onNew: async () => {} });

/** The parts of AppShell's ShellRuntime and SurfaceHost that this path goes through. */
function Session({ port }: { port: number }) {
  useSessionListRouter();
  useWorkerIndex();
  const aui = useAui();
  useEffect(() => {
    setSessionNavigator((chatId) => void aui.threads.switchToThread(chatId));
    return () => setSessionNavigator(null);
  }, [aui]);
  const { worktreePath, projectPath, projectId, chatId } = useActiveIdentity();
  const setActiveBases = useActiveBasesStore((s) => s.setActiveBases);
  useEffect(() => {
    const daemonId = getActiveDaemon().id;
    const tree = projectId ? { projectId, chatId, daemonId, port } : null;
    setActiveBases({ worktreePath, projectPath }, activeLaunchScope(projectId, worktreePath, projectPath), tree);
  }, [projectId, chatId, port, worktreePath, projectPath, setActiveBases]);
  useEffect(() => subscribeToTerminalIntents(), []);
  const open = useOpenSession();
  const openNew = useOpenNewThreadDraft();
  return (
    <>
      <output>{`${getActiveDaemon().id}:${chatId}:${projectPath}`}</output>
      <button onClick={() => void open({ workerId: 'local', projectId: 'shop', chatId: 's' })}>open s</button>
      <button onClick={() => void open({ workerId: 'local', projectId: 'shop', chatId: 't' })}>open t</button>
      <button onClick={() => void open({ workerId: 'studio', projectId: 'site', chatId: 'far' })}>open far</button>
      <button onClick={() => void aui.threads.switchToNewThread()}>new session</button>
      <button onClick={() => void openNew({ projectId: 'shop' })}>New</button>
      <WorkspaceSurface />
    </>
  );
}

function Shell({ port }: { port: number }) {
  const adapter = useMemo(() => makeChatsRemoteAdapter(port), [port]);
  return (
    <AssistantRuntimeProvider runtime={useRemoteThreadListRuntime({ runtimeHook: useThreadRuntime, adapter })}>
      <TooltipProvider>
        <SidebarProvider>
          <Session port={port} />
        </SidebarProvider>
      </TooltipProvider>
    </AssistantRuntimeProvider>
  );
}

/** The account button reads the registry in the app, which is how the Mac's own port is remembered. */
function Registry() {
  const { remove } = useDaemonRegistry();
  return <button onClick={() => void remove('studio')}>remove studio</button>;
}

/** As App.tsx: the port follows the active daemon and a switch remounts the shell. */
function Gated() {
  const { target } = useActiveDaemon();
  const port = Number(new URL(target.baseUrl).port) || 443;
  return (
    <DaemonPortProvider port={port}>
      <ConnectionStatusProvider value={{ state: 'connected', daemonStatus: 'ok' }}>
        <Registry />
        <Shell key={target.id} port={port} />
      </ConnectionStatusProvider>
    </DaemonPortProvider>
  );
}

const PLACES = { s: 'local:s:/repos/shop', t: 'local:t:/repos/shop', far: 'studio:far:/srv/site' };
async function open(chatId: keyof typeof PLACES) {
  await act(async () => void fireEvent.click(screen.getByText(`open ${chatId}`)));
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(PLACES[chatId]));
  await waitFor(() => expect(useLayoutStore.getState().activeSessionId).toBe(chatId));
}

/** Opens a terminal in the session on screen, where a dev server starts. */
async function startServer(): Promise<Pty> {
  const before = ptys.length;
  act(() => emitSurfaceIntent({ type: 'new-terminal' }));
  await waitFor(() => expect(ptys).toHaveLength(before + 1));
  const pty = ptys[before]!;
  await screen.findByTestId(`run-terminal-${pty.id}`);
  pty.handlers.onData(new TextEncoder().encode('ready on :3000\r\n'));
  await waitFor(() => expect(linesOf(pty)).toContain('ready on :3000'));
  return pty;
}
const linesOf = ({ id }: Pty) => {
  const { active } = getCachedTerminal(id)!.term.buffer;
  return Array.from({ length: active.length }, (_, y) => active.getLine(y)!.translateToString(true))
    .join('\n')
    .trim();
};
const pressEnterIn = ({ id }: Pty) => {
  const keyboard = screen.getByTestId(`run-terminal-${id}`).querySelector('textarea')!;
  act(() => void fireEvent.keyDown(keyboard, { key: 'Enter', code: 'Enter', keyCode: 13 }));
};

beforeEach(async () => {
  ptys = [];
  resetProjectsStore();
  resetSessionListLoadState();
  endOpening();
  useLastSessionStore.setState({ lastSessionId: 's', lastByProject: {} });
  useLayoutStore.setState({ ...useLayoutStore.getInitialState(), sessions: new Map() });
  network.mockImplementation(async (url) => answer(url));
  const metrics = { width: 7, fontBoundingBoxAscent: 11, fontBoundingBoxDescent: 3 };
  const context = new Proxy({}, { get: (_, key) => (key === 'measureText' ? () => metrics : () => undefined) });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never);
  host.terminal.create = (async ({ id }: { id: string }, handlers: TerminalHandlers) => {
    const pty: Pty = { id, typed: '', alive: true, handlers };
    ptys.push(pty);
    return {
      write: async (data: string) => void (pty.typed += data),
      resize: async () => {},
      kill: async () => void (pty.alive = false),
    };
  }) as never;
  render(
    <ActiveDaemonProvider initialTarget={LOCAL}>
      <Gated />
    </ActiveDaemonProvider>,
  );
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(PLACES.s));
});
afterEach(() => {
  for (const id of [...cache.keys()]) disposeCachedTerminal(id);
  vi.restoreAllMocks();
});

const visibleTab = ({ id }: Pty) => screen.findByTestId(`run-terminal-${id}`);
const press = (name: string) => act(async () => void fireEvent.click(screen.getByText(name)));

it('leaves a server running while a session on another worker is open, and its terminal usable after', async () => {
  const server = await startServer();
  await open('far');
  expect(server.alive).toBe(true);
  expect(screen.queryByTestId(`run-terminal-${server.id}`)).toBeNull();
  server.handlers.onData(new TextEncoder().encode('GET / 200\r\n'));

  await open('s');
  expect((await visibleTab(server)).style.visibility).toBe('visible');
  await waitFor(() => expect(linesOf(server)).toBe('ready on :3000\nGET / 200'));
  pressEnterIn(server);
  expect(server.typed).toBe('\r');

  const pane = useLayoutStore.getState().run!.panes[0]!;
  act(() => useLayoutStore.getState().closeRunTab(pane.id, server.id));
  expect(server.alive).toBe(false);
});

it('gives the terminal of an unsent session to the next one on its worker', async () => {
  await press('new session');
  await waitFor(() => expect(useLayoutStore.getState().activeSessionId).toMatch(/^__LOCALID_/));
  const server = await startServer();
  await open('far');
  expect(server.alive).toBe(true);
  await open('s');
  expect(screen.queryByTestId(`run-terminal-${server.id}`)).toBeNull();
  await press('new session');
  await visibleTab(server);
  pressEnterIn(server);
  expect(server.typed).toBe('\r');
});

it('keeps a server of an unsent session through the app’s own New, and shows it there', async () => {
  await press('New');
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/^local:.*:\/repos\/shop$/));
  await waitFor(() => expect(useLayoutStore.getState().activeSessionId).toMatch(/^__LOCALID_/));
  await waitFor(() => expect(useActiveBasesStore.getState().scopeKey).toBe('shop:/repos/shop'));
  const server = await startServer();
  await open('far');
  await open('s');
  await press('New');
  expect((await visibleTab(server)).style.visibility).toBe('visible');
  expect(server.alive).toBe(true);
  pressEnterIn(server);
  expect(server.typed).toBe('\r');
});

it('ends the terminals of a removed worker’s sessions, which nothing leads to any more, and no others', async () => {
  const server = await startServer();
  await open('far');
  const remote = await startServer();
  await press('remove studio');
  await waitFor(() => expect(remote.alive).toBe(false));
  expect(server.alive).toBe(true);
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('local:'));
  await open('s');
  await visibleTab(server);
});
