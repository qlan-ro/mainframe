/** Unsent messages across a daemon switch: the real provider, its keyed remount and the real sessions runtime. Import it first: it mocks the network. */
import { resetOutbox } from '@/features/chat/outbox/__tests__/outbox-kit';
import { act, render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, vi } from 'vitest';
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
  archiveChat: async () => ({ worktree: null }),
  getChatWorkflowRuns: vi.fn(async () => []),
  resumeChat: vi.fn(async () => undefined),
  chatExists: vi.fn(async () => true),
}));
const toast = vi.hoisted(() => ({
  error: vi.fn(),
  info: vi.fn(),
  success: vi.fn(),
  warning: vi.fn(),
  dismiss: vi.fn(),
}));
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
const network = vi.hoisted(() => vi.fn(() => Promise.reject(new TypeError('no network in this test'))));
vi.stubGlobal('fetch', network);
vi.stubGlobal('WebSocket', network);
vi.mock('@/lib/api/worker-id', () => ({ readWorkerId: () => new Promise(() => {}) }));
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

import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { ActiveDaemonProvider, useActiveDaemon } from '@/features/daemon/active-daemon-context';
import type { UseDaemonRegistryResult } from '@/features/daemon/use-daemon-registry';
import { useWorkerDisconnect } from '@/features/daemon/use-worker-disconnect';
import type { DaemonSwitch } from '@/features/daemon/switch-options';
import { draftItemsOf, useDraftContent } from '@/features/chat/composer/draft-content/draft-content-store';
import { useComposerSegments } from '@/features/chat/composer/segments/segment-store';
import { useSessionReferences } from '@/features/chat/composer/sessions/session-reference-store';
import { forgetWorkers } from '@/lib/unsent-shelf';
import { DaemonPortProvider } from '../../runtime/daemon-port-context';
import { getDraftConfig, setDraftConfig, useDraftConfigStore, type DraftCfg } from '../../runtime/draft-config';
import { useSessionsThreadList } from '../../runtime/use-sessions-thread-list';
import { useSessionListRouter } from '../../ws/use-session-list-router';

export const LOCAL: DaemonTarget = {
  id: 'local',
  kind: 'local',
  label: 'Local',
  baseUrl: 'http://127.0.0.1:1',
  token: null,
};
export const REMOTE: DaemonTarget = {
  ...LOCAL,
  id: 'remote-1',
  kind: 'remote',
  label: 'Remote',
  baseUrl: 'http://127.0.0.1:2',
};
export const THIRD: DaemonTarget = { ...REMOTE, id: 'remote-2', baseUrl: 'http://127.0.0.1:3' };
export const SETUP: DraftCfg = { projectId: 'p1', adapterId: 'claude', model: 'opus' };

export let client: AssistantClient;
export let switchTo: DaemonSwitch;
export const [toasts, chatList] = [toast, listChats];

function Body() {
  client = useAui();
  useSessionListRouter();
  return null;
}
function Session({ extra }: { extra?: ReactNode }) {
  const runtime = useSessionsThreadList();
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <Body />
      {extra}
    </AssistantRuntimeProvider>
  );
}
function Shell({ extra }: { extra?: ReactNode }) {
  const daemon = useActiveDaemon();
  switchTo = daemon.switchTo;
  useWorkerDisconnect({
    activeId: daemon.target.id,
    switchTo: (_id: string, how) => daemon.switchTo(LOCAL, how),
  } as UseDaemonRegistryResult);
  return <Session key={daemon.target.id} extra={extra} />;
}
/** `extra` stands inside the runtime, beside the router. */
export const mount = (extra?: ReactNode) =>
  render(
    <DaemonPortProvider port={1}>
      <ActiveDaemonProvider initialTarget={getActiveDaemon()}>
        <Shell extra={extra} />
      </ActiveDaemonProvider>
    </DaemonPortProvider>,
  );

export const flush = () => act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
export const main = () => client.threads.getState().mainThreadId;
/** The person sends the new session on screen to `target`. */
export const go = async (target: DaemonTarget) => {
  await act(async () => switchTo(target, { carry: 'written' }));
  await flush();
};
/** The person opens something on `target`, or lands there. */
export const visit = async (target: DaemonTarget) => {
  await act(async () => switchTo(target));
  await flush();
};
/** Presses the last toast's Undo. */
export const undo = async () => {
  const [, { action }] = toast.info.mock.lastCall as [string, { action: { onClick: () => void } }];
  await act(async () => action.onClick());
  await flush();
};
export const prose = () => ({
  text: client.composer.getState().text,
  files: client.composer.getState().attachments.map(({ name }) => name),
  quote: useComposerSegments.getState().byThread[main()]?.liveQuote?.text,
});
/** Everything an Undo must leave alone when it is refused. */
export const state = () => ({
  daemon: getActiveDaemon().id,
  main: main(),
  config: getDraftConfig(main()),
  prose: prose(),
  items: draftItemsOf(main()).map(({ note }) => note),
});
export const NO_PROSE = { text: '', files: [], quote: undefined };
export const PROSE = { text: 'compare @Prior', files: ['notes.txt'], quote: 'quoted' };
/** As the attachment adapter leaves a file it has read. */
const NOTES = { type: 'text', text: `data:text/plain;base64,${btoa('my notes')}` } as const;
export const codeNote = (note: string) =>
  ({ kind: 'code', filePath: 'a', startLine: 1, endLine: 1, lineContent: 'a', note }) as const;

export async function openDraft(extra?: ReactNode): Promise<string> {
  mount(extra);
  await flush();
  await act(async () => void (await client.threads.switchToNewThread()));
  await flush();
  act(() => setDraftConfig(main(), SETUP));
  return main();
}
export const openSession = async (id: unknown = 'chat-9') => {
  await act(async () => void (await client.threads.switchToThread(id as string)));
  await flush();
};

export async function fill() {
  const id = main();
  act(() => {
    useComposerSegments.getState().append(id, { quote: 'quoted', liveText: '' });
    useDraftContent.getState().add(id, [codeNote('n')]);
    useSessionReferences.getState().record(id, 'Prior', '/logs/prior.jsonl');
  });
  await act(async () => {
    await client.composer.addAttachment({ id: 'f', type: 'document', name: 'notes.txt', content: [NOTES] });
    client.composer.setText('compare @Prior');
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  // Each daemon has a last session, which it would otherwise open.
  listChats.mockResolvedValue([{ id: 'chat-9', title: 'Other', projectId: 'p9' } as Chat]);
  setActiveDaemon(LOCAL);
  resetOutbox();
  useSessionReferences.setState({ byThread: {} });
  useDraftConfigStore.setState({ drafts: new Map() });
  useComposerSegments.setState({ byThread: {} });
  useDraftContent.setState({ byThread: {} });
});
afterEach(() => {
  setActiveDaemon(LOCAL);
  forgetWorkers(() => true);
  expect(network).not.toHaveBeenCalled();
});
