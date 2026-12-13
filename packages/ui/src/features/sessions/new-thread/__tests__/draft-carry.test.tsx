// @vitest-environment jsdom
/** A draft across a daemon switch (C14): the real provider, its keyed remount and the real sessions runtime. */
import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AssistantRuntimeProvider, useAui, type AssistantClient } from '@assistant-ui/react';
import type { Chat, DaemonTarget } from '@qlan-ro/mainframe-types';

const listChats = vi.hoisted(() => vi.fn(async (): Promise<Chat[]> => []));
vi.mock('../../../../lib/daemon/acp-sessions', () => ({
  createAcpSession: vi.fn(),
  resolveChatCwd: async () => '/projects/p1',
}));
vi.mock('../../../../lib/api/chats', () => ({
  getChat: vi.fn(async (_port: number, id: string) => ({ id, projectId: 'p1' }) as Chat),
  listChats,
  getChatWorkflowRuns: vi.fn(async () => []),
  resumeChat: vi.fn(async () => undefined),
  chatExists: vi.fn(async () => true),
}));
const toast = vi.hoisted(() => ({ error: vi.fn(), info: vi.fn(), success: vi.fn(), warning: vi.fn() }));
vi.mock('@/lib/toast', () => ({ mfToast: toast }));
vi.mock('../../../../lib/daemon/acp-clients', () => ({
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
// Nothing here may reach a daemon.
const network = vi.hoisted(() => vi.fn(() => Promise.reject(new TypeError('no network in this test'))));
vi.stubGlobal('fetch', network);
vi.stubGlobal('WebSocket', network);
vi.mock('@/lib/lsp', () => ({ rebindLspToActiveDaemon: vi.fn(async () => undefined) }));
vi.mock('@/lib/daemon/dispose-daemon-session', () => ({ disposeDaemonSession: vi.fn() }));
vi.mock('../../../../lib/daemon/ws-client', () => {
  const [call, listen] = [vi.fn(), vi.fn(() => () => {})];
  const daemonWs = { connected: true, setPort: call, connect: call, disconnect: call, send: call };
  return {
    daemonWs: { ...daemonWs, subscribe: call, unsubscribe: call, onEvent: listen, subscribeConnection: listen },
    DaemonWsClient: class {},
  };
});

import { createAcpSession } from '@/lib/daemon/acp-sessions';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { ActiveDaemonProvider, useActiveDaemon } from '@/features/daemon/active-daemon-context';
import { draftItemsOf, useDraftContent } from '@/features/chat/composer/draft-content/draft-content-store';
import { useComposerSegments } from '@/features/chat/composer/segments/segment-store';
import { sessionReferencesFor, useSessionReferences } from '@/features/chat/composer/sessions/session-reference-store';
import { failUnsent, holdUnsent, useUnsentMessages } from '@/features/chat/composer/unsent/unsent-store';
import { useSandboxStore } from '@/store/sandbox';
import { chatControllerRegistry } from '../../runtime/chat-controller-registry';
import { createForLocal, isCreatePending } from '../../runtime/new-thread-coordinator';
import { DaemonPortProvider } from '../../runtime/daemon-port-context';
import { getDraftConfig, setDraftConfig, type DraftCfg } from '../../runtime/draft-config';
import { useNewThreadReady } from '../../runtime/new-thread-ready-store';
import { useSessionsThreadList } from '../../runtime/use-sessions-thread-list';
import { useSessionListRouter } from '../../ws/use-session-list-router';
import { startDraftGeneration } from '../draft-generation';

const LOCAL: DaemonTarget = {
  id: 'local',
  kind: 'local',
  label: 'Local',
  baseUrl: 'http://127.0.0.1:1',
  token: null,
};
const REMOTE: DaemonTarget = {
  ...LOCAL,
  id: 'remote-1',
  kind: 'remote',
  label: 'Remote',
  baseUrl: 'http://127.0.0.1:2',
};
const SETUP: DraftCfg = { projectId: 'p1', adapterId: 'claude', model: 'opus' };

let client: AssistantClient;
let switchTo: (target: DaemonTarget) => Promise<void>;

function Body() {
  client = useAui();
  useSessionListRouter();
  return null;
}
function Session() {
  const runtime = useSessionsThreadList();
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <Body />
    </AssistantRuntimeProvider>
  );
}
function Shell() {
  const daemon = useActiveDaemon();
  switchTo = daemon.switchTo;
  return <Session key={daemon.target.id} />;
}
const mount = () =>
  render(
    <DaemonPortProvider port={1}>
      <ActiveDaemonProvider initialTarget={LOCAL}>
        <Shell />
      </ActiveDaemonProvider>
    </DaemonPortProvider>,
  );

const flush = () => act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
const main = () => client.threads.getState().mainThreadId;
const go = async (target: DaemonTarget) => {
  await act(async () => switchTo(target));
  await flush();
};
/** Presses the last toast's Undo. */
const undo = async () => {
  const [, { action }] = toast.info.mock.lastCall as [string, { action: { onClick: () => void } }];
  await act(async () => action.onClick());
  await flush();
};
const prose = () => ({
  text: client.composer.getState().text,
  files: client.composer.getState().attachments.map(({ name }) => name),
  quote: useComposerSegments.getState().byThread[main()]?.liveQuote?.text,
});
/** Everything an Undo must leave alone when it is refused. */
const state = () => ({
  daemon: getActiveDaemon().id,
  main: main(),
  config: getDraftConfig(main()),
  prose: prose(),
  items: draftItemsOf(main()).map(({ note }) => note),
});
const NO_PROSE = { text: '', files: [], quote: undefined };
const PROSE = { text: 'compare @Prior', files: ['notes.txt'], quote: 'quoted' };
const codeNote = (note: string) =>
  ({ kind: 'code', filePath: 'a', startLine: 1, endLine: 1, lineContent: 'a', note }) as const;

async function openDraft(): Promise<string> {
  mount();
  await flush();
  await act(async () => void (await client.threads.switchToNewThread()));
  await flush();
  act(() => setDraftConfig(main(), SETUP));
  return main();
}
const openSession = async () => {
  await act(async () => void (await client.threads.switchToThread('chat-9')));
  await flush();
};

async function fill() {
  const id = main();
  act(() => {
    useComposerSegments.getState().append(id, { quote: 'quoted', liveText: '' });
    useDraftContent.getState().add(id, [codeNote('n')]);
    useSessionReferences.getState().record(id, 'Prior', '/logs/prior.jsonl');
    useSandboxStore.getState().addCapture({ type: 'screenshot', imageDataUrl: 'data:image/png;base64,A' });
  });
  await act(async () => {
    await client.composer.addAttachment({ id: 'f', type: 'document', name: 'notes.txt', content: [] });
    client.composer.setText('compare @Prior');
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  // Each daemon has a last session, which it would otherwise open.
  listChats.mockResolvedValue([{ id: 'chat-9', title: 'Other', projectId: 'p9' } as Chat]);
  setActiveDaemon(LOCAL);
  useUnsentMessages.setState({ entries: [] });
  useSandboxStore.setState({ captures: [] });
});
afterEach(() => {
  setActiveDaemon(LOCAL);
  expect(network).not.toHaveBeenCalled();
});

it('takes prose, quotes and files along, says what it left, and Undo brings it all back', async () => {
  const before = await openDraft();
  await fill();
  await go(REMOTE);
  expect(main()).toMatch(/^__LOCALID_/);
  expect(main()).not.toBe(before);
  expect(state()).toMatchObject({ daemon: REMOTE.id, config: undefined, prose: PROSE, items: [] });
  expect(sessionReferencesFor(main()).size).toBe(0);
  expect(toast.info).toHaveBeenCalledExactlyOnceWith(
    'Draft changed',
    expect.objectContaining({
      description: 'Removed 1 capture, 1 code note and 1 session mention',
      action: expect.objectContaining({ label: 'Undo' }),
    }),
  );

  // What was written since comes back too.
  await act(async () => client.composer.setText('compare @Prior, carefully'));
  await undo();
  expect(state()).toMatchObject({
    daemon: LOCAL.id,
    config: SETUP,
    prose: { ...PROSE, text: 'compare @Prior, carefully' },
    items: ['n'],
  });
  expect(Object.fromEntries(sessionReferencesFor(main()))).toEqual({ Prior: '/logs/prior.jsonl' });
  expect(useSandboxStore.getState().captures).toHaveLength(1);
  expect(useNewThreadReady.getState().isReady(main())).toBe(true);
});

it('offers Undo when only checkout-bound content was left behind', async () => {
  const id = await openDraft();
  act(() => useDraftContent.getState().add(id, [codeNote('bound only')]));
  await go(REMOTE);
  expect(state()).toMatchObject({ prose: NO_PROSE, items: [] });
  expect(toast.info).toHaveBeenCalledWith(
    'Draft changed',
    expect.objectContaining({ description: 'Removed 1 code note' }),
  );
  await undo();
  expect(state()).toMatchObject({ daemon: LOCAL.id, items: ['bound only'] });
});

const TUNING = { permissionMode: 'default', planMode: false, effort: null, fast: false, ultracode: false } as const;
const REMOTE_SETUP: DraftCfg = { ...SETUP, ...TUNING, projectId: 'remote-project', adaptiveThinking: false };

it.each<[string, (id: string) => unknown]>([
  [
    'is being sent',
    (id) => {
      vi.mocked(createAcpSession).mockReturnValueOnce(new Promise(() => {}));
      void createForLocal(id, 1);
      expect(isCreatePending(id)).toBe(true);
    },
  ],
  ['became a session', (id) => chatControllerRegistry.getOrCreate(id, 1).setRemoteId('created-chat')],
  ['was left for another session', openSession],
  ['was replaced in its slot', (id) => act(() => startDraftGeneration(id))],
  [
    'went back to its daemon by hand',
    async () => {
      await go(LOCAL);
      act(() => setDraftConfig(main(), { ...SETUP, projectId: 'p2' }));
    },
  ],
])('refuses an Undo once the carried draft %s', async (_what, then) => {
  await openDraft();
  await fill();
  await go(REMOTE);
  const id = main();
  act(() => setDraftConfig(id, REMOTE_SETUP));
  await then(id);
  const before = state();
  await undo();
  expect(state()).toEqual(before);
  expect(toast.info).toHaveBeenLastCalledWith('Nothing to undo', expect.anything());
  chatControllerRegistry.dispose(id);
});

it('opens the last session as ever when there was nothing to bring', async () => {
  await openDraft();
  await go(REMOTE);
  expect(main()).toBe('chat-9');
  expect(toast.info).not.toHaveBeenCalled();
});

it('brings nothing from a session', async () => {
  await openDraft();
  await openSession();
  await act(async () => client.composer.setText('to the session'));
  act(() => useDraftContent.getState().add('chat-9', [codeNote('n')]));
  listChats.mockResolvedValue([]);
  await go(REMOTE);
  expect(prose().text).toBe('');
  expect(toast.info).not.toHaveBeenCalled();
});

it('leaves a draft alone when its own daemon is chosen again', async () => {
  const id = await openDraft();
  await fill();
  await go(LOCAL);
  expect(main()).toBe(id);
  expect(state()).toMatchObject({ config: SETUP, prose: PROSE, items: ['n'] });
  expect(toast.info).not.toHaveBeenCalled();
});

it('leaves an unsent message on its daemon, for the draft opened on return', async () => {
  listChats.mockResolvedValue([]);
  const id = await openDraft();
  act(() => {
    const entry = { threadId: id, draft: { text: 'unsent', items: [], attachments: [], references: {} }, sent: [] };
    failUnsent(holdUnsent(entry), new Error('no'));
  });
  const owner = () => useUnsentMessages.getState().entries[0]!.threadId;
  await go(REMOTE);
  expect(owner()).not.toBe(main());
  await go(LOCAL);
  expect(main()).not.toBe(id);
  expect(owner()).toBe(main());
});
