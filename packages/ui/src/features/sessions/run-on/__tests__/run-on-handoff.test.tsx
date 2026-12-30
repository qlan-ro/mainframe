// @vitest-environment jsdom
/** Run on across a real daemon switch: the draft opens on the worker, Send waits for a confirmed project, Back keeps the prompt. */
import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AssistantRuntimeProvider, useAui, type AssistantClient } from '@assistant-ui/react';
import type { Chat, DaemonTarget } from '@qlan-ro/mainframe-types';

const listChats = vi.hoisted(() => vi.fn(async (): Promise<Chat[]> => []));
vi.mock('@/lib/daemon/acp-sessions', () => ({ createAcpSession: vi.fn(), resolveChatCwd: async () => '/p' }));
vi.mock('@/lib/api/chats', () => ({
  getChat: vi.fn(async (_port: number, id: string) => ({ id, projectId: 'p1' }) as Chat),
  listChats,
  getChatWorkflowRuns: vi.fn(async () => []),
  resumeChat: vi.fn(async () => undefined),
  chatExists: vi.fn(async () => true),
}));
const getGitCheckoutStatus = vi.hoisted(() =>
  vi.fn(async () => ({
    isGitRepo: true,
    branch: 'main',
    commit: '1111111aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    ahead: 2,
    behind: 0,
    uncommitted: 1,
  })),
);
vi.mock('@/lib/api/git', () => ({ getGitCheckoutStatus }));
const getProjectFolders = vi.hoisted(() => vi.fn(async (): Promise<string[]> => []));
vi.mock('@/lib/api/projects', async (original) => ({ ...(await original<object>()), getProjectFolders }));
vi.mock('@/lib/toast', () => ({ mfToast: { error: vi.fn(), info: vi.fn(), success: vi.fn(), warning: vi.fn() } }));
vi.mock('@/lib/daemon/acp-clients', () => ({
  getAcpFacadeClient: vi.fn(() => ({
    ensureConnected: vi.fn(async () => undefined),
    onSessionUpdate: vi.fn(() => () => {}),
    onPermissionRequest: vi.fn(() => () => {}),
    onElicitationRequest: vi.fn(() => () => {}),
    onRequestCancelled: vi.fn(() => () => {}),
    onGap: vi.fn(() => () => {}),
    resume: vi.fn(async () => ({})),
  })),
  resetAcpFacadeClients: vi.fn(),
}));
const network = vi.hoisted(() => vi.fn(() => Promise.reject(new TypeError('no network in this test'))));
vi.stubGlobal('fetch', network);
vi.stubGlobal('WebSocket', network);
vi.mock('@/lib/api/worker-id', () => ({ readWorkerId: () => new Promise(() => {}) }));
vi.mock('@/lib/lsp', () => ({ rebindLspToActiveDaemon: vi.fn(async () => undefined) }));
vi.mock('@/lib/daemon/dispose-daemon-session', () => ({ disposeDaemonSession: vi.fn() }));
vi.mock('@/lib/daemon/ws-client', () => {
  const [call, listen] = [vi.fn(), vi.fn(() => () => {})];
  const daemonWs = { connected: true, setPort: call, connect: call, disconnect: call, send: call };
  return {
    daemonWs: { ...daemonWs, subscribe: call, unsubscribe: call, onEvent: listen, subscribeConnection: listen },
    DaemonWsClient: class {},
  };
});

import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { ActiveDaemonProvider, useActiveDaemon } from '@/features/daemon/active-daemon-context';
import type { DaemonSwitch } from '@/features/daemon/switch-options';
import { draftItemsOf, useDraftContent } from '@/features/chat/composer/draft-content/draft-content-store';
import { forgetWorkers } from '@/lib/unsent-shelf';
import { useProjectsStore } from '@/store/projects';
import { chatControllerRegistry } from '../../runtime/chat-controller-registry';
import { DaemonPortProvider } from '../../runtime/daemon-port-context';
import { getDraftConfig, setDraftConfig, type DraftCfg } from '../../runtime/draft-config';
import { useSessionsThreadList } from '../../runtime/use-sessions-thread-list';
import { useSessionListRouter } from '../../ws/use-session-list-router';
import {
  acceptRunOnProject,
  cancelRunOn,
  useRunOnHandoff,
  runOnBlocks,
  startRunOn,
  useRunOnStore,
} from '../run-on-handoff';

const LOCAL: DaemonTarget = {
  id: 'local',
  kind: 'local',
  label: 'This Mac',
  baseUrl: 'http://127.0.0.1:1',
  token: null,
};
const SERVER: DaemonTarget = { ...LOCAL, id: 'srv', kind: 'remote', label: 'build-01', baseUrl: 'http://127.0.0.1:2' };
const OTHER: DaemonTarget = { ...SERVER, id: 'other', baseUrl: 'http://127.0.0.1:3' };
const SETUP: DraftCfg = { projectId: 'p1', adapterId: 'claude', model: 'opus' };

let client: AssistantClient;
let switchTo: DaemonSwitch;

function Body() {
  client = useAui();
  useSessionListRouter();
  const handoff = useRunOnHandoff(client.threads.getState().mainThreadId);
  return handoff ? <span data-testid="destination">{handoff.workerId}</span> : null;
}
function Session() {
  return (
    <AssistantRuntimeProvider runtime={useSessionsThreadList()}>
      <Body />
    </AssistantRuntimeProvider>
  );
}
function Shell() {
  const daemon = useActiveDaemon();
  switchTo = daemon.switchTo;
  return <Session key={daemon.target.id} />;
}

const flush = () => act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
const main = () => client.threads.getState().mainThreadId;
const text = () => client.composer.getState().text;

async function openDraft(setup: DraftCfg): Promise<string> {
  render(
    <DaemonPortProvider port={1}>
      <ActiveDaemonProvider initialTarget={getActiveDaemon()}>
        <Shell />
      </ActiveDaemonProvider>
    </DaemonPortProvider>,
  );
  await flush();
  await act(async () => void (await client.threads.switchToNewThread()));
  await flush();
  act(() => setDraftConfig(main(), setup));
  return main();
}

const run = (threadId: string, worker: DaemonTarget) =>
  startRunOn({ threadId, port: 1, workerId: worker.id, switchToWorker: (_id, how) => switchTo(worker, how) });

async function runOnServer(threadId: string) {
  await act(async () => run(threadId, SERVER));
  await flush();
}

beforeEach(() => {
  // The server has a last session, which it would open for a draft it was not handed.
  listChats.mockResolvedValue([{ id: 'chat-9', title: 'Other', projectId: 'w9' } as Chat]);
  getGitCheckoutStatus.mockClear();
  setActiveDaemon(LOCAL);
  useRunOnStore.setState({ handoff: null });
  useProjectsStore.setState({ projects: [{ id: 'p1', name: 'Website', path: '/src/web' } as never] });
});
afterEach(() => {
  setActiveDaemon(LOCAL);
  forgetWorkers(() => true);
  expect(network).not.toHaveBeenCalled();
});

it('opens even an empty draft on the worker and holds Send until that project is accepted', async () => {
  const before = await openDraft(SETUP);
  await runOnServer(before);

  expect(getActiveDaemon().id).toBe(SERVER.id);
  expect(document.querySelector('[data-testid="destination"]')?.textContent).toBe('srv');
  expect(main()).toMatch(/^__LOCALID_/);
  expect(getDraftConfig(main())).toBeUndefined();
  expect(useRunOnStore.getState().handoff?.origin.project).toEqual({
    id: 'p1',
    name: 'Website',
    path: '/src/web',
    checkout: {
      isGitRepo: true,
      branch: 'main',
      commit: '1111111aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      ahead: 2,
      behind: 0,
      uncommitted: 1,
    },
  });
  expect(runOnBlocks(main())).toBe(true);

  act(() => setDraftConfig(main(), { ...SETUP, projectId: 'w1' }));
  expect(runOnBlocks(main())).toBe(true);
  act(() => acceptRunOnProject('w1'));
  expect(runOnBlocks(main())).toBe(false);
  act(() => setDraftConfig(main(), { ...SETUP, projectId: 'w2' }));
  expect(runOnBlocks(main())).toBe(true);
});

it('goes back with what was typed on the worker, in the project it had', async () => {
  const before = await openDraft(SETUP);
  await runOnServer(before);
  await act(async () => client.composer.setText('typed on the server'));

  act(() => cancelRunOn(switchTo));
  await flush();

  expect(getActiveDaemon().id).toBe(LOCAL.id);
  expect(text()).toBe('typed on the server');
  expect(getDraftConfig(main())).toMatchObject({ projectId: 'p1' });
  expect(useRunOnStore.getState().handoff).toBeNull();
});

it('brings the code notes that stayed behind back into the draft on Back', async () => {
  const before = await openDraft(SETUP);
  const note = { kind: 'code', filePath: 'a.ts', startLine: 1, endLine: 1, lineContent: 'a', note: 'why?' } as const;
  act(() => useDraftContent.getState().add(before, [note]));
  await runOnServer(before);
  expect(draftItemsOf(main())).toEqual([]);
  act(() => cancelRunOn(switchTo));
  await flush();
  expect(draftItemsOf(main())).toMatchObject([note]);
});

it.each<[what: string, () => unknown]>([
  ['opened a session', () => client.threads.switchToThread('chat-9')],
  ['chose another worker', () => run(main(), OTHER)],
  ['sent the draft', () => chatControllerRegistry.getOrCreate(main(), 1).setRemoteId('sent')],
])('does not move the draft once the person %s while its checkout was read', async (_what, then) => {
  const before = await openDraft(SETUP);
  let fail!: (error: Error) => void;
  getGitCheckoutStatus.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
  const first = run(before, SERVER);
  await act(async () => void (await then()));
  const [active, open] = [getActiveDaemon().id, main()];
  fail(new Error('late'));
  await act(async () => first);
  await flush();
  expect([getActiveDaemon().id, main()]).toEqual([active, open]);
  expect(active).not.toBe(SERVER.id);
  expect(useRunOnStore.getState().handoff?.workerId).not.toBe(SERVER.id);
  chatControllerRegistry.dispose(before);
});

it('keeps the place it came from when a second Run on fails', async () => {
  await runOnServer(await openDraft(SETUP));
  const refuse = () => Promise.reject(new Error('unreachable'));
  await act(async () => {
    const again = startRunOn({ threadId: main(), port: 1, workerId: OTHER.id, switchToWorker: refuse });
    await expect(again).rejects.toThrow('unreachable');
  });
  expect(useRunOnStore.getState().handoff).toMatchObject({ workerId: SERVER.id, origin: { worker: { id: LOCAL.id } } });
});

it('asks nothing of a draft that had no project', async () => {
  const before = await openDraft({ ...SETUP, projectId: null });
  await runOnServer(before);
  expect(useRunOnStore.getState().handoff?.origin.project).toBeUndefined();
  expect(runOnBlocks(main())).toBe(false);
});

it.each([
  ['has no folder', [], true],
  ['links one', ['/src/web'], undefined],
])('has no checkout to compare only when the named project %s', async (_what, folders, folderless) => {
  useProjectsStore.setState({ projects: [{ id: 'p1', name: 'Website', path: '/src/web', kind: 'named' } as never] });
  getProjectFolders.mockResolvedValueOnce(folders);
  await runOnServer(await openDraft(SETUP));
  expect(useRunOnStore.getState().handoff?.origin.project?.folderless).toBe(folderless);
  expect(getGitCheckoutStatus).toHaveBeenCalledTimes(folderless ? 0 : 1);
});

it('reads the selected source worktree on the origin worker without leaking it to remote calls', async () => {
  const before = await openDraft({ ...SETUP, worktreePath: '/src/web/.worktrees/feat-x', branchName: 'feat/x' });
  await runOnServer(before);
  expect(getGitCheckoutStatus).toHaveBeenCalledWith(1, 'p1', { worktreePath: '/src/web/.worktrees/feat-x' });
});

it('reads the selected linked folder on the origin worker, never carries it to the remote worker, and restores it on Back', async () => {
  const before = await openDraft({ ...SETUP, boundProjectPath: '/src/brochures' });
  await runOnServer(before);

  expect(getActiveDaemon().id).toBe(SERVER.id);
  expect(getDraftConfig(main())).toBeUndefined();
  expect(getGitCheckoutStatus).toHaveBeenCalledExactlyOnceWith(1, 'p1', { folder: '/src/brochures' });
  expect(useRunOnStore.getState().handoff?.origin.project?.path).toBe('/src/brochures');

  act(() => cancelRunOn(switchTo));
  await flush();

  expect(getActiveDaemon().id).toBe(LOCAL.id);
  expect(getDraftConfig(main())).toMatchObject({ projectId: 'p1', boundProjectPath: '/src/brochures' });
});

it('leaves an ordinary switch to open the last session', async () => {
  await openDraft(SETUP);
  await act(async () => switchTo(SERVER));
  await flush();
  expect(main()).toBe('chat-9');
});

it('leaves project worker prose behind when a grant ends', async () => {
  setActiveDaemon({ ...SERVER, id: 'workspace:ended' });
  await openDraft(SETUP);
  await act(async () => client.composer.setText('private workspace note'));
  await act(async () => switchTo(LOCAL));
  await flush();
  expect(main()).toBe('chat-9');
});
