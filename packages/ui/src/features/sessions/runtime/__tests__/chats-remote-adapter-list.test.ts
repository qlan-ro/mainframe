import { describe, it, expect, vi } from 'vitest';
import type { Chat } from '@qlan-ro/mainframe-types';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import {
  custom,
  mockListChats,
  FIXTURE,
  FIXTURE_ARCHIVED,
  makeChatsRemoteAdapter,
  resetSessionListLoadState,
  useSessionListLoadState,
} from './chats-remote-adapter-fixtures';

vi.mock('../../../../lib/api/chats', () => ({
  listChats: vi.fn(),
  getChat: vi.fn(),
  renameChat: vi.fn(),
  archiveChat: vi.fn(),
  discardChat: vi.fn(),
  unarchiveChat: vi.fn(),
}));

vi.mock('../archive-confirm-bridge', () => ({
  takeArchiveChoice: vi.fn(),
  takeDiscard: vi.fn().mockReturnValue(false),
  takeLocalOnlyRemoval: vi.fn().mockReturnValue(false),
}));

vi.mock('../new-thread-coordinator', () => ({
  createForLocal: vi.fn(),
}));

describe('chats-remote-adapter — list maps chats via chatToThreadCustom', () => {
  it('maps an active chat to a regular thread carrying its remoteId and custom fields', async () => {
    mockListChats.mockResolvedValueOnce([FIXTURE]);
    const adapter = makeChatsRemoteAdapter(31415);
    const result = await adapter.list();
    expect(result.threads[0]?.status).toBe('regular');
    expect(result.threads[0]?.remoteId).toBe('chat-1');
    expect(custom(result.threads[0]?.custom).pinned).toBe(true);
  });
});

describe('chats-remote-adapter — list keeps an unchanged chat’s custom identity', () => {
  it('reuses custom across reloads when only cost/token fields moved', async () => {
    const adapter = makeChatsRemoteAdapter(3000);
    mockListChats.mockResolvedValueOnce([FIXTURE]);
    const first = await adapter.list();
    mockListChats.mockResolvedValueOnce([{ ...FIXTURE, totalCost: 2.5, totalTokensInput: 1200 }]);
    const second = await adapter.list();

    expect(second.threads[0]!.custom).toBe(first.threads[0]!.custom);
  });

  it('hands out a fresh custom once a projected field moves', async () => {
    const adapter = makeChatsRemoteAdapter(3000);
    mockListChats.mockResolvedValueOnce([FIXTURE]);
    const first = await adapter.list();
    mockListChats.mockResolvedValueOnce([{ ...FIXTURE, tags: ['backend', 'ui'] }]);
    const second = await adapter.list();

    expect(second.threads[0]!.custom).not.toBe(first.threads[0]!.custom);
    expect(custom(second.threads[0]!.custom).tags).toEqual(['backend', 'ui']);
  });
});

describe('chats-remote-adapter — list requests temporary chats too (todo #346)', () => {
  it('calls listChats(port, { includeTemporary: true })', async () => {
    mockListChats.mockResolvedValueOnce([FIXTURE]);
    const adapter = makeChatsRemoteAdapter(31415);
    await adapter.list();
    expect(mockListChats).toHaveBeenCalledExactlyOnceWith(31415, { includeTemporary: true });
  });
});

it('drops an old daemon list before it can mark the current list loaded', async () => {
  const original = getActiveDaemon();
  let resolve!: (value: Chat[]) => void;
  const pending = new Promise<Chat[]>((done) => (resolve = done));
  mockListChats.mockReturnValueOnce(pending);
  useSessionListLoadState.setState({ loaded: false, failed: false });
  const list = makeChatsRemoteAdapter(1).list();
  try {
    setActiveDaemon({ ...original, id: 'remote-test' });
    resolve([FIXTURE]);
    expect(await list).toEqual({ threads: [] });
    expect(useSessionListLoadState.getState().loaded).toBe(false);
  } finally {
    setActiveDaemon(original);
  }
});

it('ignores a list started before a reset even when the daemon identity matches again', async () => {
  let resolve!: (value: Chat[]) => void;
  mockListChats.mockReturnValueOnce(new Promise<Chat[]>((done) => (resolve = done)));
  const list = makeChatsRemoteAdapter(1).list();
  resetSessionListLoadState();
  resolve([FIXTURE]);
  expect(await list).toEqual({ threads: [] });
  expect(useSessionListLoadState.getState()).toMatchObject({ loaded: false, failed: false });
});

describe('chats-remote-adapter — list latches the load flag', () => {
  it('marks loaded only when listChats resolves, never when it rejects (#312)', async () => {
    useSessionListLoadState.setState({ loaded: false });
    const adapter = makeChatsRemoteAdapter(31415);

    mockListChats.mockRejectedValueOnce(new Error('daemon down'));
    await expect(adapter.list()).rejects.toThrow('daemon down');
    expect(useSessionListLoadState.getState().loaded).toBe(false);

    mockListChats.mockResolvedValueOnce([]);
    await adapter.list();
    expect(useSessionListLoadState.getState().loaded).toBe(true);
  });

  it('says whether the last request failed, while loaded stays latched', async () => {
    useSessionListLoadState.setState({ loaded: false, failed: false });
    const adapter = makeChatsRemoteAdapter(31415);
    mockListChats.mockResolvedValueOnce([]);
    await adapter.list();

    mockListChats.mockRejectedValueOnce(new Error('daemon down'));
    await expect(adapter.list()).rejects.toThrow('daemon down');
    expect(useSessionListLoadState.getState()).toMatchObject({ loaded: true, failed: true });

    mockListChats.mockResolvedValueOnce([]);
    await adapter.list();
    expect(useSessionListLoadState.getState()).toMatchObject({ loaded: true, failed: false });
  });
});

describe('chats-remote-adapter — list records whether the latest request failed', () => {
  const failed = () => useSessionListLoadState.getState().failed;

  it('says so until a later one succeeds', async () => {
    useSessionListLoadState.setState({ failed: false });
    const adapter = makeChatsRemoteAdapter(31415);
    mockListChats.mockRejectedValueOnce(new Error('daemon down'));
    await expect(adapter.list()).rejects.toThrow('daemon down');
    expect(failed()).toBe(true);

    mockListChats.mockResolvedValueOnce([FIXTURE]);
    await adapter.list();
    expect(failed()).toBe(false);
  });

  it.each([
    ['fails', true],
    ['succeeds', false],
  ])('keeps the latest answer when an earlier request %s after it', async (_, earlierFails) => {
    useSessionListLoadState.setState({ failed: false });
    const adapter = makeChatsRemoteAdapter(31415);
    let answer = { settle: (_chats: Chat[]) => undefined as void, fail: (_error: Error) => undefined as void };
    mockListChats.mockImplementationOnce(() => new Promise((settle, fail) => (answer = { settle, fail })));
    const earlier = adapter.list().catch(() => undefined);
    if (earlierFails) mockListChats.mockResolvedValueOnce([FIXTURE]);
    else mockListChats.mockRejectedValueOnce(new Error('daemon down'));
    await adapter.list().catch(() => undefined);
    const latest = failed();
    if (earlierFails) answer.fail(new Error('daemon down'));
    else answer.settle([FIXTURE]);
    await earlier;
    expect(failed()).toBe(latest);
    expect(latest).toBe(!earlierFails);
  });
});

describe('chats-remote-adapter — list maps archived chat status', () => {
  it('threads[0].status is archived for an archived chat', async () => {
    mockListChats.mockResolvedValueOnce([FIXTURE_ARCHIVED]);
    const adapter = makeChatsRemoteAdapter(31415);
    const result = await adapter.list();
    expect(result.threads[0]?.status).toBe('archived');
  });
});

describe('chats-remote-adapter — list records side-chat mappings from sideChatId', () => {
  it('registers the parent for a chat that carries sideChatId', async () => {
    const { isRegisteredSideChatId, parentOfSideChat, __resetSideChatRegistryForTests } =
      await import('../../../side-chat/side-chat-ids');
    __resetSideChatRegistryForTests();
    mockListChats.mockResolvedValueOnce([{ ...FIXTURE, sideChatId: 'chat-side-1' }]);
    const adapter = makeChatsRemoteAdapter(31415);

    await adapter.list();

    expect(isRegisteredSideChatId('chat-side-1')).toBe(true);
    expect(parentOfSideChat('chat-side-1')).toBe('chat-1');
    __resetSideChatRegistryForTests();
  });
});
