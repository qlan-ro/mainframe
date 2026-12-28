/** The window around a session's terminals, with real worker switches. Only the network and the Mac's PTYs are fakes. Import it first: it mocks. */
import { useEffect, useMemo } from 'react';
import {
  AssistantRuntimeProvider,
  useAui,
  useExternalStoreRuntime,
  useRemoteThreadListRuntime,
} from '@assistant-ui/react';
import type { ThreadMessage } from '@assistant-ui/react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, vi } from 'vitest';
import type { TerminalHandlers } from '@qlan-ro/mainframe-types';
import { host, LOCAL, network } from '@/features/settings/panes/account/__tests__/account-harness';
import { ConnectionStatusProvider } from '@/app/ConnectionStatusContext';
import { SidebarProvider } from '@/components/ui/sidebar';
import { TooltipProvider } from '@/components/ui/tooltip';
import { ActiveDaemonProvider, useActiveDaemon } from '@/features/daemon/active-daemon-context';
import { useDaemonRegistry } from '@/features/daemon/use-daemon-registry';
import { endOpening } from '@/features/sessions/navigation-turn';
import { useNewThreadSwitchPending } from '@/features/sessions/new-thread/new-thread-switch-pending';
import { useSelectDraftProject } from '@/features/sessions/new-thread/use-select-draft-project';
import { useOpenSession } from '@/features/sessions/open-session';
import { makeChatsRemoteAdapter } from '@/features/sessions/runtime/chats-remote-adapter';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { resetSessionListLoadState } from '@/features/sessions/runtime/list-load-state';
import { useWorkerIndex } from '@/features/sessions/runtime/use-worker-index';
import { useActiveIdentity } from '@/features/sessions/use-active-identity';
import { useSessionListRouter } from '@/features/sessions/ws/use-session-list-router';
import { cache, disposeCachedTerminal, getCachedTerminal } from '@/features/terminal/terminal-cache-lifecycle';
import { useWaitingTerminals } from '@/features/terminal/use-waiting-terminals';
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
import { closeTerminalsOf } from '@/store/worker-terminals';

vi.mock('@xterm/xterm/css/xterm.css', () => ({}));
vi.mock('@/lib/daemon/acp-session-config', async (original) => ({
  ...(await original<typeof import('@/lib/daemon/acp-session-config')>()),
  applySetupConfig: async () => {},
}));
/** The first send creates the session on its worker. */
vi.mock('@/lib/daemon/acp-sessions', async (original) => ({
  ...(await original<typeof import('@/lib/daemon/acp-sessions')>()),
  createAcpSession: async (_port: number, _adapterId: string, { projectId }: { projectId: string }) => {
    const sent = chat('sent', projectId);
    WORKERS['127.0.0.1']!.chats.push(sent);
    return sent;
  },
}));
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
/** What each worker has: this Mac two sessions of one project and none of another, Studio one. */
const workersAtFirst = (): Record<string, { projects: object[]; chats: ReturnType<typeof chat>[] }> => ({
  '127.0.0.1': {
    projects: [
      { id: 'shop', name: 'Shop', path: '/repos/shop' },
      { id: 'blog', name: 'Blog', path: '/repos/blog' },
    ],
    chats: [chat('s', 'shop'), chat('t', 'shop')],
  },
  'studio.example.com': {
    projects: [{ id: 'site', name: 'Site', path: '/srv/site' }],
    chats: [chat('far', 'site')],
  },
});
let WORKERS = workersAtFirst();
function answer(url: string) {
  const { hostname, pathname } = new URL(url);
  const { projects, chats } = WORKERS[hostname]!;
  const ok = (data: unknown) => Response.json({ success: true, data });
  if (pathname === '/api/projects') return ok(projects);
  if (pathname === '/api/chats') return ok(chats);
  if (pathname === '/api/adapters') return ok([{ id: 'claude', name: 'Claude', installed: true, models: [] }]);
  if (pathname.endsWith('/launch/status')) return ok({ statuses: {}, tunnelUrls: {}, effectivePath: '/repos/shop' });
  const one = chats.find(({ id }) => pathname === `/api/chats/${id}`);
  return one ? ok(one) : ok([]);
}

/** The Mac's PTYs, as the desktop shell hands them out: `kill` ends the shell and all that runs in it. */
export interface Pty {
  id: string;
  typed: string;
  alive: boolean;
  handlers: TerminalHandlers;
}
export let ptys: Pty[];

const useThreadRuntime = () =>
  useExternalStoreRuntime<ThreadMessage>({ isRunning: false, messages: [], onNew: async () => {} });

/** The first send, and the list the worker's `chat.created` has the app read. */
async function send(aui: ReturnType<typeof useAui>) {
  await aui.threads.item('main').initialize();
  await aui.threads.reload();
}

/** The parts of AppShell's ShellRuntime, ChatsSurface and SurfaceHost that this path goes through. */
function Session({ port }: { port: number }) {
  useSessionListRouter();
  useWorkerIndex();
  const aui = useAui();
  useEffect(() => {
    setSessionNavigator(async (chatId) => {
      await aui.threads.switchToThread(chatId);
      return true;
    });
    return () => setSessionNavigator(null);
  }, [aui]);
  const { worktreePath, projectPath, projectId, chatId, draftFolder } = useActiveIdentity();
  const setActiveBases = useActiveBasesStore((s) => s.setActiveBases);
  useEffect(() => {
    const daemonId = getActiveDaemon().id;
    const tree = projectId ? { projectId, chatId, draftFolder, daemonId, port } : null;
    setActiveBases({ worktreePath, projectPath }, activeLaunchScope(projectId, worktreePath, projectPath), tree);
  }, [projectId, chatId, draftFolder, port, worktreePath, projectPath, setActiveBases]);
  useEffect(() => subscribeToTerminalIntents(), []);
  useWaitingTerminals();
  const open = useOpenSession();
  const openNew = useOpenNewThreadDraft();
  const pick = useSelectDraftProject();
  return (
    <>
      <output data-testid="place">{`${getActiveDaemon().id}:${chatId}:${projectPath}`}</output>
      <button onClick={() => void open({ workerId: 'local', projectId: 'shop', chatId: 's' })}>open s</button>
      <button onClick={() => void open({ workerId: 'local', projectId: 'shop', chatId: 't' })}>open t</button>
      <button onClick={() => void open({ workerId: 'studio', projectId: 'site', chatId: 'far' })}>open far</button>
      <button onClick={() => void aui.threads.switchToNewThread()}>new session</button>
      <button onClick={() => void openNew({})}>New</button>
      <button onClick={() => void openNew({ projectId: 'shop' })}>New in Shop</button>
      <button onClick={() => void openNew({ projectId: 'blog' })}>New in Blog</button>
      <button onClick={() => void openNew({ projectId: null })}>New without a project</button>
      <button onClick={() => void pick('shop')}>pick Shop</button>
      <button onClick={() => void send(aui)}>send</button>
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
export async function open(chatId: keyof typeof PLACES) {
  await act(async () => void fireEvent.click(screen.getByText(`open ${chatId}`)));
  await waitFor(() => expect(screen.getByTestId('place')).toHaveTextContent(PLACES[chatId]));
  await waitFor(() => expect(useLayoutStore.getState().activeSessionId).toBe(chatId));
}

/** Opens a terminal in the session on screen, where a dev server starts. */
export async function startServer(): Promise<Pty> {
  const before = ptys.length;
  act(() => emitSurfaceIntent({ type: 'new-terminal' }));
  await waitFor(() => expect(ptys).toHaveLength(before + 1));
  const pty = ptys[before]!;
  await screen.findByTestId(`run-terminal-${pty.id}`);
  pty.handlers.onData(new TextEncoder().encode('ready on :3000\r\n'));
  await waitFor(() => expect(linesOf(pty)).toContain('ready on :3000'));
  return pty;
}
export const linesOf = ({ id }: Pty) => {
  const { active } = getCachedTerminal(id)!.term.buffer;
  return Array.from({ length: active.length }, (_, y) => active.getLine(y)!.translateToString(true))
    .join('\n')
    .trim();
};
export const pressEnterIn = ({ id }: Pty) => {
  const keyboard = screen.getByTestId(`run-terminal-${id}`).querySelector('textarea')!;
  act(() => void fireEvent.keyDown(keyboard, { key: 'Enter', code: 'Enter', keyCode: 13 }));
};

beforeEach(async () => {
  ptys = [];
  WORKERS = workersAtFirst();
  resetProjectsStore();
  resetSessionListLoadState();
  endOpening();
  useNewThreadSwitchPending.setState({ count: 0 });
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
  await waitFor(() => expect(screen.getByTestId('place')).toHaveTextContent(PLACES.s));
});
afterEach(() => {
  closeTerminalsOf(() => true);
  for (const id of [...cache.keys()]) disposeCachedTerminal(id);
  vi.restoreAllMocks();
});

export const visibleTab = ({ id }: Pty) => screen.findByTestId(`run-terminal-${id}`);
export const press = (name: string) => act(async () => void fireEvent.click(screen.getByText(name)));

/** Waits until the session on screen is an unsent one, in that place. */
export async function inUnsent(scope: string | null) {
  await waitFor(() => expect(useLayoutStore.getState().activeSessionId).toMatch(/^__LOCALID_/));
  await waitFor(() => expect(useActiveBasesStore.getState().scopeKey).toBe(scope));
}
export const SHOP = 'shop:/repos/shop';
export const BLOG = 'blog:/repos/blog';
/** An unsent session in a place has a server, and the person has been on another worker since. */
export async function leaveServerIn(action: string, scope: string | null): Promise<Pty> {
  await press(action);
  await inUnsent(scope);
  const server = await startServer();
  await open('far');
  await open('s');
  return server;
}
