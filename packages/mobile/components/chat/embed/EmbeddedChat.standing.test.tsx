/** Chats that take no message any more, and who else reads the ones that do. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AppState } from 'react-native';
import type { Chat } from '@qlan-ro/mainframe-types';
import { beforeEach, expect, it, vi } from 'vitest';
import { useSharedDirectory } from '../../../lib/shared-bots/directory';
import { useChatsStore } from '../../../store/chats';
import { composerDraftKey, updateDraft, useComposerDrafts } from '../../../store/composer-drafts';
import { useServersStore } from '../../../store/servers';
import { EmbeddedChat } from './EmbeddedChat';

const api = vi.hoisted(() => ({
  getMoveLink: vi.fn(),
  getProjectBots: vi.fn(),
  getChatShare: vi.fn(),
  getChat: vi.fn(),
  getOutgoingHandoffs: vi.fn(),
  releaseHandoff: vi.fn(),
}));
const cloud = vi.hoisted(() => ({ account: null as object | null, request: vi.fn() }));
const followed = vi.hoisted(() => vi.fn(async (_moved: object, _open: () => boolean) => {}));
vi.mock('./PushedRequestCard', () => ({ PushedRequestCard: () => null }));
vi.mock('../NotifyCard', () => ({ NotifyCard: () => null }));
vi.mock('../../../lib/open-push', () => ({ followMove: followed }));
const page = vi.hoisted(() => ({ queueRows: [] as object[], request: vi.fn(async () => true) }));
const copied = vi.hoisted(() => vi.fn());
vi.mock('../../../lib/api', () => api);
vi.mock('../../../lib/copy', () => ({ copyText: copied }));
vi.mock('../../../lib/shared-bots/gateway', () => ({}));
vi.mock('../../../lib/cloud/account', () => ({ useCloudAccount: { getState: () => cloud, subscribe() {} } }));
vi.mock('../../../lib/worker-projects', () => ({
  workerIdentity: async ({ id }: { id: string }) => {
    if (id === 'offline') throw new Error('offline');
    return `db-${id}`;
  },
}));
vi.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: React.PropsWithChildren) => children,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock('expo/fetch', () => ({}));
vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('../KeyboardDock', () => ({ KeyboardDock: ({ children }: React.PropsWithChildren) => children }));
vi.mock('../ChatFindBar', () => ({ ChatFindBar: () => null }));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'id' }));
vi.mock('expo-secure-store', () => ({}));
vi.mock('expo-router', () => ({ useFocusEffect() {}, useIsFocused: () => true, usePreventRemove: () => undefined }));
vi.mock('react-native-teleport', () => ({ PortalHost: () => null }));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async () => null, setItem: async () => {} },
}));
vi.mock('../../ui/spin', () => ({ Spin: () => null }));
vi.mock('../ActiveTasksStrip', () => ({ ActiveTasksStrip: () => null }));
vi.mock('../../../hooks/useTaskResultToasts', () => ({ useTaskResultToasts: () => undefined }));
vi.mock('../AgentOutboxChip', () => ({ AgentOutboxChip: () => <p>Held messages</p> }));
vi.mock('../ChatQuotaPill', () => ({ ChatQuotaPill: () => null }));
vi.mock('../ChatHeader', () => ({ ChatHeader: () => null }));
vi.mock('../../voice/ReadingBar', () => ({ ReadingBar: () => null }));
vi.mock('./EmbeddedComposer', () => ({
  EmbeddedComposer: ({ notice }: { notice?: string }) => <textarea aria-label="Reply" title={notice} />,
}));
vi.mock('./TranscriptHost', () => ({
  useTranscriptHost: () => ({
    activate: () => () => {},
    request: page.request,
    failure: null,
    state: { chatId: 'c1', running: false, queueRows: page.queueRows, heldRows: [] },
    find: { state: null, command() {} },
    pages: { state: null },
  }),
}));

const server = (id: string) => ({ id, label: `${id} worker`, host: `https://${id}.example`, pairedAt: 1 });
const chat = (more: object = {}) => ({ id: 'c1', projectId: 'p1', adapterId: 'claude', ...more }) as unknown as Chat;
const link = (workerId: string) => ({ moveId: 'm', workerId, projectId: 'p2', fingerprint: 'f' });

async function open(more?: object) {
  useChatsStore.setState({ chats: [chat(more)] });
  await act(async () => void render(<EmbeddedChat chatId="c1" readOnly={false} />));
}

beforeEach(() => {
  vi.clearAllMocks();
  api.getMoveLink.mockResolvedValue(null);
  api.getProjectBots.mockResolvedValue({ bots: [], removed: [] });
  api.getChatShare.mockResolvedValue({ state: 'none', checked: true });
  api.getOutgoingHandoffs.mockResolvedValue([]);
  api.releaseHandoff.mockResolvedValue(true);
  cloud.account = { transport: cloud.request };
  page.queueRows = [];
  useComposerDrafts.setState({ drafts: {}, sending: {} });
  useSharedDirectory.setState({ projects: [] });
  useServersStore.setState({
    servers: [server('here'), server('studio'), server('offline')],
    activeId: 'here',
    disconnected: [],
    status: { here: 'connected' },
  });
});

const ORIGINAL = ' · This original is read-only';
it.each([
  ['a paired worker', 'worker:db-studio', `Continued on studio worker${ORIGINAL}. Open it from Projects.`],
  [
    'an unknown worker',
    'worker:db-x',
    `Continued on another worker${ORIGINAL}. Open it in Mainframe on your computer.`,
  ],
  [
    'a project worker',
    'workspace:w',
    `Continued on a project worker${ORIGINAL}. Open it in Mainframe on your computer.`,
  ],
  ['a member', 'member:m2', `Olivia took this session over${ORIGINAL}`],
  ['a member this phone can’t name', 'member:m9', `Someone in the project took this session over${ORIGINAL}`],
])('takes no message in a chat that went to %s', async (_who, workerId, note) => {
  useSharedDirectory.setState({ projects: [{ members: [{ membershipId: 'm2', name: 'Olivia' }] }] as never });
  api.getMoveLink.mockResolvedValue(link(workerId));
  await open();
  expect(screen.getByText(note)).toBeVisible();
  expect(screen.queryByLabelText('Reply')).toBeNull();
  expect(screen.queryByText('Held messages')).toBeNull();
});

it('keeps a removed bot’s chat readable, with its queue and an unsent message to copy', async () => {
  page.queueRows = [{ messageId: 'q1', content: 'Water the ferns', pauseReason: 'Iris was removed' }];
  updateDraft(composerDraftKey('here', 'c1'), () => ({ text: 'Half a thought', images: [] }));
  api.getProjectBots.mockResolvedValue({ bots: [], removed: [{ name: 'Iris', chatId: 'c1' }] });
  await open();
  expect(screen.getByText('Iris was removed. You can still read this chat.')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Resume' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Show queued messages' }));
  fireEvent.click(screen.getByRole('button', { name: /^Queued message 1,/ }));
  expect(screen.queryByRole('button', { name: 'Edit queued message 1' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Copy queued message 1 to composer' }));
  fireEvent.click(screen.getByText('Copy your unsent message'));
  expect(copied.mock.calls).toEqual([['Water the ferns'], ['Half a thought']]);
  fireEvent.click(screen.getByRole('button', { name: 'Show queued messages' }));
  fireEvent.click(screen.getByRole('button', { name: /^Queued message 1,/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Remove queued message 1' }));
  expect(page.request).toHaveBeenCalledWith('c1', { type: 'remove-queued', chatId: 'c1', messageId: 'q1' });
});

it('takes no message in the chat of a removed bot without a project', async () => {
  api.getProjectBots.mockResolvedValue({ bots: [], removed: [{ name: 'Finch', chatId: 'c1' }] });
  await open({ projectId: 'mainframe-no-project', noProject: true });
  expect(screen.getByText('Finch was removed. You can still read this chat.')).toBeVisible();
  expect(screen.queryByLabelText('Reply')).toBeNull();
  expect(api.getChatShare).not.toHaveBeenCalled();
});

it('notices a move made elsewhere when the phone comes back, and keeps it when the worker drops off', async () => {
  await open();
  expect(screen.getByLabelText('Reply')).toBeVisible();
  const resume = () => act(async () => (AppState as unknown as { emit: (s: string) => void }).emit('active'));
  api.getMoveLink.mockResolvedValue(link('workspace:w'));
  await resume();
  expect(screen.queryByLabelText('Reply')).toBeNull();
  api.getMoveLink.mockRejectedValue(new Error('offline'));
  await resume();
  expect(screen.queryByLabelText('Reply')).toBeNull();
});

it('doesn’t wait for Cloud to say that the chat moved', async () => {
  api.getMoveLink.mockResolvedValue(link('workspace:w'));
  api.getChatShare.mockReturnValue(new Promise(() => {}));
  await open();
  expect(screen.queryByLabelText('Reply')).toBeNull();
});

it.each([
  ['project', 'Everyone in the project can read what you send.'],
  ['selected', 'The people you share this session with can read what you send.'],
])('says who follows a chat shared with %s', async (audience, notice) => {
  api.getChatShare.mockResolvedValue({ state: 'live', sourceId: 's', share: { audience }, checked: true });
  await open();
  expect(screen.getByLabelText('Reply')).toHaveAttribute('title', notice);
});

it('says why a missing folder stops the session', async () => {
  await open({ directoryMissing: true, missingDirectoryPath: '/work/garden' });
  expect(screen.getByText(/folder is missing on its worker \(\/work\/garden\)/)).toBeVisible();
  expect(screen.queryByLabelText('Reply')).toBeNull();
});

it('warns before a send that a missing additional folder would refuse', async () => {
  await open({ missingInputFolders: ['/work/docs'] });
  expect(screen.getByLabelText('Reply')).toHaveAttribute(
    'title',
    'This session can’t take a message until these folders are back on its worker: /work/docs.',
  );
});

const moved = { to: 'worker:db-studio', chatId: 'copy' };

it('leads from an old notification to the chat that stands for this one', async () => {
  api.getChat.mockResolvedValue(chat({ moved }));
  useChatsStore.setState({ chats: [], chatsLoaded: true });
  await act(async () => void render(<EmbeddedChat chatId="c1" readOnly={false} />));
  expect(api.getChat).toHaveBeenCalledExactlyOnceWith('c1');
  expect(followed).toHaveBeenCalledExactlyOnceWith(moved, expect.any(Function));
  expect(followed.mock.calls[0]![1]()).toBe(true);
  cleanup();
  expect(followed.mock.calls[0]![1]()).toBe(false);
});

it('leaves a chat on screen that moves while someone reads it', async () => {
  await open();
  await act(async () => useChatsStore.getState().updateChat({ id: 'c1', moved }));
  expect(followed).not.toHaveBeenCalled();
});

const HELD = { chatId: 'c1', offerId: 'o1', projectId: 'north', recipientId: 'm2', prepared: false };
/** The worker's record of the offer, and what Cloud answers about it. */
function offered(status: string, source: object = {}, held: object = {}) {
  useSharedDirectory.setState({ projects: [{ members: [{ membershipId: 'm2', name: 'Olivia' }] }] as never });
  api.getOutgoingHandoffs.mockResolvedValue([{ ...HELD, ...held }]);
  cloud.request.mockImplementation(async ({ path }: { path: string }) => {
    const data = path.endsWith('/source') ? source : { id: 'o1', projectId: 'north', recipientId: 'm2', status };
    return { status: 200, body: { success: true, data } };
  });
}

const ON_COMPUTER = 'Open it in Mainframe on your computer.';
it.each<[string, object, string]>([
  ['pending', {}, 'Waiting for Olivia to take over. What you do until then goes along.'],
  ['accepted', { online: false, state: 'busy' }, 'Olivia accepted. The session moves while both workers are online.'],
  ['accepted', { online: true, state: 'busy' }, 'Olivia accepted. The session goes over once the agent is done.'],
  [
    'accepted',
    { online: true, state: 'review' },
    `Olivia accepted, but something new in the session needs your OK before it goes. ${ON_COMPUTER}`,
  ],
  ['accepted', { online: true, state: 'git' }, `Olivia accepted, but the session can’t go yet. ${ON_COMPUTER}`],
])('says where a hand-off stands that is %s with %o', async (status, source, note) => {
  offered(status, source);
  await open();
  expect(screen.getByText(note)).toBeVisible();
  expect(screen.getByLabelText('Reply')).toBeVisible();
});

const READY = /^Olivia accepted and still has to finish taking the session over\./;

it('takes no message in a chat that rests for its recipient, until it is taken back', async () => {
  offered('accepted', {}, { prepared: true });
  await open();
  expect(screen.getByText(READY)).toBeVisible();
  expect(screen.queryByLabelText('Reply')).toBeNull();
  api.releaseHandoff.mockImplementation(async () => {
    api.getOutgoingHandoffs.mockResolvedValue([]);
    return true;
  });
  await act(async () => fireEvent.click(screen.getByText('Take back')));
  expect(cloud.request.mock.calls.map(([{ path }]) => path)).toContain('/v1/projects/north/handoffs/o1/withdraw');
  expect(api.releaseHandoff).toHaveBeenCalledExactlyOnceWith('c1', 'o1');
  expect(screen.getByLabelText('Reply')).toBeVisible();
});

it('says that a chat rests also when Cloud can’t be asked', async () => {
  offered('accepted', {}, { prepared: true });
  cloud.account = null;
  await open();
  expect(screen.getByText(READY)).toBeVisible();
  expect(screen.queryByText('Take back')).toBeNull();
});

it('says who has the chat before its worker heard that the hand-off is complete', async () => {
  offered('completed', {}, { prepared: true });
  await open();
  expect(screen.getByText(`Olivia took this session over${ORIGINAL}`)).toBeVisible();
  expect(screen.queryByText('Take back')).toBeNull();
});

it('notices while it is on screen that the chat came to rest', async () => {
  vi.useFakeTimers();
  try {
    offered('accepted', { online: true, state: 'busy' });
    await open();
    expect(screen.getByLabelText('Reply')).toBeVisible();
    offered('accepted', {}, { prepared: true });
    await act(() => vi.advanceTimersByTimeAsync(15_000));
    expect(screen.queryByLabelText('Reply')).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});
