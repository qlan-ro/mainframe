/** The thread-list adapter over the chats API. `initialize` is covered by `new-thread-create-once.test.tsx`. */
import { useRecentChats } from '@/features/recent-chats/recent-chats';
import { beforeEach, expect, it, vi } from 'vitest';
import type { Chat } from '@qlan-ro/mainframe-types';
import { parentOfSideChat } from '@/features/side-chat/side-chat-ids';
import { archiveChat, discardChat, getChat, listChats, unarchiveChat } from '@/lib/api/chats';
import { renameAcpSession } from '@/lib/daemon/acp-sessions';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { stageArchiveChoice, stageDiscard, stageLocalOnlyRemoval } from '../archive-confirm-bridge';
import { mfToast } from '@/lib/toast';
import { recordCoordinatorFork, useCoordinatorForkIndex } from '@/features/chat/messages/coordinator-fork-index';
import { makeChatsRemoteAdapter } from '../chats-remote-adapter';
import { resetSessionListLoadState, useSessionListLoadState } from '../list-load-state';

vi.mock('@/lib/api/chats');
vi.mock('@/lib/daemon/acp-sessions');
vi.mock('@/lib/toast', () => ({ mfToast: { warning: vi.fn() } }));

const PORT = 31415;
const CHAT = {
  id: 'chat-1',
  adapterId: 'claude',
  projectId: 'p1',
  status: 'active',
  updatedAt: '2026-06-06T00:00:00.000Z',
  totalCost: 0,
  pinned: true,
  tags: ['backend'],
} as Chat;
const list = vi.mocked(listChats);
const loadState = () => {
  const { loaded, failed } = useSessionListLoadState.getState();
  return { loaded, failed };
};

beforeEach(() => {
  vi.resetAllMocks();
  resetSessionListLoadState();
  useCoordinatorForkIndex.setState({ workers: {} });
  useRecentChats.setState({ chats: [] });
});

it('lists recent chats, temporary ones included, and keeps the custom of one whose row did not change', async () => {
  const adapter = makeChatsRemoteAdapter(PORT);
  const other = { ...CHAT, id: 'chat-2', status: 'archived', sideChatId: 'side-2' } as Chat;
  list.mockResolvedValueOnce([CHAT, other]);
  const first = await adapter.list();
  expect(list).toHaveBeenCalledExactlyOnceWith(PORT, { includeTemporary: true, recent: 100, keep: [] });
  expect(first.threads).toMatchObject([
    { remoteId: 'chat-1', status: 'regular', custom: { pinned: true } },
    { remoteId: 'chat-2', status: 'archived' },
  ]);
  expect(parentOfSideChat('side-2')).toBe('chat-2');

  list.mockResolvedValueOnce([
    { ...CHAT, totalCost: 2.5, totalTokensInput: 1200 },
    { ...other, tags: ['backend', 'ui'] },
  ]);
  const second = await adapter.list();
  expect(second.threads[0]!.custom).toBe(first.threads[0]!.custom);
  expect(second.threads[1]!.custom).toMatchObject({ tags: ['backend', 'ui'] });
});

it('asks for this worker’s older coordinator forks and every chat opened in this run', async () => {
  recordCoordinatorFork(getActiveDaemon().id, 'home', 'reply', 'old-fork');
  recordCoordinatorFork('another-worker', 'home', 'reply', 'foreign-fork');
  useRecentChats.setState({
    chats: [
      { workerId: getActiveDaemon().id, id: 'opened' },
      { workerId: getActiveDaemon().id, id: '__LOCALID_unsent' },
      { workerId: 'another-worker', id: 'opened-there' },
    ],
  });
  list.mockResolvedValueOnce([]);
  await makeChatsRemoteAdapter(PORT).list();
  expect(list).toHaveBeenCalledExactlyOnceWith(PORT, {
    includeTemporary: true,
    recent: 100,
    keep: ['opened', 'old-fork'],
  });
});

it.each([
  ['the daemon was switched', () => setActiveDaemon({ ...getActiveDaemon(), id: 'remote-test' })],
  ['the list state was reset', resetSessionListLoadState],
])('drops a list that answers after %s', async (_when, change) => {
  const original = getActiveDaemon();
  let answer!: (chats: Chat[]) => void;
  list.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  const late = makeChatsRemoteAdapter(PORT).list();
  try {
    change();
    answer([CHAT]);
    expect(await late).toEqual({ threads: [] });
    expect(loadState()).toEqual({ loaded: false, failed: false });
  } finally {
    setActiveDaemon(original);
  }
});

it('latches loaded on the first list that arrives, and says whether the last one failed (#312)', async () => {
  const adapter = makeChatsRemoteAdapter(PORT);
  const fail = async () => {
    list.mockRejectedValueOnce(new Error('daemon down'));
    await expect(adapter.list()).rejects.toThrow('daemon down');
    return loadState();
  };
  const load = async () => {
    list.mockResolvedValueOnce([]);
    await adapter.list();
    return loadState();
  };
  expect(await fail()).toEqual({ loaded: false, failed: true });
  expect(await load()).toEqual({ loaded: true, failed: false });
  expect(await fail()).toEqual({ loaded: true, failed: true });
  expect(await load()).toEqual({ loaded: true, failed: false });
});

it.each([true, false])(
  'keeps the latest answer when an earlier request settles after it, failing: %s',
  async (fails) => {
    const adapter = makeChatsRemoteAdapter(PORT);
    let settle!: () => void;
    list.mockReturnValueOnce(
      new Promise((resolve, reject) => (settle = () => (fails ? reject(new Error('late')) : resolve([CHAT])))),
    );
    const earlier = adapter.list().catch(() => undefined);
    if (fails) list.mockResolvedValueOnce([CHAT]);
    else list.mockRejectedValueOnce(new Error('daemon down'));
    await adapter.list().catch(() => undefined);
    expect(loadState().failed).toBe(!fails);
    settle();
    await earlier;
    expect(loadState().failed).toBe(!fails);
  },
);

it('opens a temporary chat, refuses a side chat, and keeps an open automation chat hidden on reload', async () => {
  const adapter = makeChatsRemoteAdapter(PORT);
  const open = (chat: Partial<Chat>) => {
    vi.mocked(getChat).mockResolvedValueOnce({ ...CHAT, ...chat });
    return adapter.fetch(CHAT.id);
  };
  const temporary = await open({ temporary: true, parentChatId: null });
  expect(temporary).toMatchObject({ remoteId: 'chat-1', status: 'regular' });
  expect(temporary.custom).not.toHaveProperty('hiddenAutomationChat');
  await expect(open({ temporary: true, parentChatId: 'chat-parent' })).rejects.toThrow(/side chat/i);

  const automation = { automationRunId: 'run-1', parentChatId: 'parent' };
  expect((await open(automation)).custom).toMatchObject({ hiddenAutomationChat: true });
  list.mockResolvedValueOnce([{ ...CHAT, ...automation }]);
  expect((await adapter.list()).threads[0]?.custom).toHaveProperty('hiddenAutomationChat', true);
});

it('renames over ACP on the listed chat’s adapter, unarchives on the daemon, and leaves the title to it', async () => {
  const adapter = makeChatsRemoteAdapter(PORT);
  await adapter.rename('unlisted', 'Draft title');
  list.mockResolvedValueOnce([CHAT]);
  await adapter.list();
  await adapter.rename('chat-1', 'New title');
  expect(vi.mocked(renameAcpSession).mock.calls).toEqual([
    [PORT, 'unlisted', 'Draft title', undefined],
    [PORT, 'chat-1', 'New title', CHAT.adapterId],
  ]);
  await adapter.unarchive('chat-1');
  expect(unarchiveChat).toHaveBeenCalledExactlyOnceWith(PORT, 'chat-1');
  const title = await adapter.generateTitle('chat-1', []);
  expect(await title.getReader().read()).toEqual({ done: true, value: undefined });
});

it.each(['archive', 'delete'] as const)('%s does what was staged for that chat, once', async (verb) => {
  const adapter = makeChatsRemoteAdapter(PORT);
  const ids = ['plain', 'keeps-worktree', 'drops-worktree', 'temporary', 'ghost'];
  const run = async () => {
    vi.resetAllMocks();
    vi.mocked(archiveChat).mockResolvedValue({ worktree: null });
    for (const id of ids) await adapter[verb](id);
    return { archived: vi.mocked(archiveChat).mock.calls, discarded: vi.mocked(discardChat).mock.calls };
  };
  stageArchiveChoice('keeps-worktree', { deleteWorktree: false });
  stageArchiveChoice('drops-worktree', { deleteWorktree: true });
  stageDiscard('temporary');
  stageLocalOnlyRemoval('ghost');
  expect(await run()).toEqual({
    archived: [
      [PORT, 'plain', false],
      [PORT, 'keeps-worktree', false],
      [PORT, 'drops-worktree', true],
    ],
    discarded: [[PORT, 'temporary']],
  });
  expect(await run()).toEqual({ archived: ids.map((id) => [PORT, id, false]), discarded: [] });
});

it.each<[string, 'removed' | 'in_use' | null, unknown[][]]>([
  [
    'warns with the reason when the daemon kept the worktree',
    'in_use',
    [
      [
        'Worktree kept',
        {
          description: 'A session still runs in it. Delete it from the branch menu when nothing in it is needed.',
        },
      ],
    ],
  ],
  ['says nothing when the worktree was removed', 'removed', []],
  ['says nothing when no removal was asked for', null, []],
])('archive %s', async (_what, worktree, warnings) => {
  stageArchiveChoice('chat-1', { deleteWorktree: true });
  vi.mocked(archiveChat).mockResolvedValueOnce({ worktree });
  await makeChatsRemoteAdapter(PORT).archive('chat-1');
  expect(vi.mocked(mfToast.warning).mock.calls).toEqual(warnings);
});
