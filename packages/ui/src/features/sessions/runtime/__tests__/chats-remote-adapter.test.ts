import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { describe, it, expect, afterEach, vi, type MockedFunction } from 'vitest';
import type { Chat } from '@qlan-ro/mainframe-types';
import type { SessionCustom } from '../../view-model/chat-to-thread-custom';

// Helper to narrow the `custom` field to our SessionCustom type in tests.
function custom(c: Record<string, unknown> | undefined): SessionCustom {
  return c as unknown as SessionCustom;
}

// ---------------------------------------------------------------------------
// Mocks — registered BEFORE any imports of the module under test
// ---------------------------------------------------------------------------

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

// Controller registry mock — initialize consults the per-thread controller so a
// create that already happened (onNew) is not repeated, and a create it performs
// is stamped onto the controller (so a late onNew doesn't repeat it either).
interface FakeController {
  hasRemoteId: () => boolean;
  getDaemonId: () => string;
  setRemoteId: (id: string) => void;
  setRemoteIdCalls: string[];
  remoteId: string | null;
  localId: string;
}
const fakeControllers = new Map<string, FakeController>();
function makeFakeController(localId: string, remoteId: string | null = null): FakeController {
  const ctrl: FakeController = {
    localId,
    remoteId,
    setRemoteIdCalls: [],
    hasRemoteId: () => ctrl.remoteId != null,
    getDaemonId: () => ctrl.remoteId ?? ctrl.localId,
    setRemoteId: (id: string) => {
      ctrl.setRemoteIdCalls.push(id);
      ctrl.remoteId = id;
    },
  };
  return ctrl;
}
vi.mock('../chat-controller-registry', () => ({
  chatControllerRegistry: {
    getOrCreate: (id: string) => {
      const existing = fakeControllers.get(id);
      if (existing) return existing;
      const created = makeFakeController(id, null);
      fakeControllers.set(id, created);
      return created;
    },
    adopt: (controller: FakeController, remoteId: string) => {
      controller.setRemoteId(remoteId);
      fakeControllers.set(remoteId, controller);
    },
  },
}));

// Import AFTER mocks so the module under test picks them up.
import { makeChatsRemoteAdapter } from '../chats-remote-adapter';
import { resetSessionListLoadState, useSessionListLoadState } from '../list-load-state';
import { listChats, getChat, renameChat, archiveChat, discardChat, unarchiveChat } from '../../../../lib/api/chats';
import { takeArchiveChoice, takeDiscard, takeLocalOnlyRemoval } from '../archive-confirm-bridge';
import { createForLocal } from '../new-thread-coordinator';

// ---------------------------------------------------------------------------
// Typed mock helpers
// ---------------------------------------------------------------------------

const mockListChats = listChats as MockedFunction<typeof listChats>;
const mockGetChat = getChat as MockedFunction<typeof getChat>;
const mockRenameChat = renameChat as MockedFunction<typeof renameChat>;
const mockArchiveChat = archiveChat as MockedFunction<typeof archiveChat>;
const mockDiscardChat = discardChat as MockedFunction<typeof discardChat>;
const mockUnarchiveChat = unarchiveChat as MockedFunction<typeof unarchiveChat>;
const mockTakeArchiveChoice = takeArchiveChoice as MockedFunction<typeof takeArchiveChoice>;
const mockTakeDiscard = takeDiscard as MockedFunction<typeof takeDiscard>;
const mockTakeLocalOnlyRemoval = takeLocalOnlyRemoval as MockedFunction<typeof takeLocalOnlyRemoval>;
const mockCreateForLocal = createForLocal as MockedFunction<typeof createForLocal>;

// ---------------------------------------------------------------------------
// Fixture
// ---------------------------------------------------------------------------

const FIXTURE: Chat = {
  id: 'chat-1',
  adapterId: 'claude',
  projectId: 'p1',
  status: 'active',
  displayStatus: 'waiting',
  createdAt: '2026-06-01T00:00:00.000Z',
  updatedAt: '2026-06-06T00:00:00.000Z',
  totalCost: 0,
  totalTokensInput: 0,
  totalTokensOutput: 0,
  lastContextTokensInput: 0,
  temporary: false,
  noProject: false,
  pinned: true,
  tags: ['backend'],
  detectedPrs: [{ number: 7, url: 'https://github.com/o/r/pull/7', owner: 'o', repo: 'r', source: 'created' as const }],
  worktreePath: '/wt/a',
};

const FIXTURE_ARCHIVED: Chat = {
  ...FIXTURE,
  status: 'archived',
};

afterEach(() => {
  vi.clearAllMocks();
  fakeControllers.clear();
});

// ---------------------------------------------------------------------------
// chats-remote-adapter — list
// ---------------------------------------------------------------------------

// Field-by-field mapping coverage (pinned/worktreePath/displayStatus/...) lives in
// view-model/__tests__/chat-to-thread-custom.test.ts. This test only proves the
// adapter wires listChats() through chatToThreadCustom() into the returned threads.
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

// ---------------------------------------------------------------------------
// chats-remote-adapter — list includes temporary chats (todo #346)
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// chats-remote-adapter — fetch
// ---------------------------------------------------------------------------

describe('chats-remote-adapter — fetch maps one chat', () => {
  it('can open an automation chat without listing it, and respects a later orphan listing', async () => {
    const chat = { ...FIXTURE, automationRunId: 'run-1', parentChatId: 'parent' };
    mockGetChat.mockResolvedValueOnce(chat);
    mockListChats.mockResolvedValueOnce([chat]);
    const adapter = makeChatsRemoteAdapter(31415);

    await expect(adapter.fetch(chat.id)).resolves.toMatchObject({
      remoteId: chat.id,
      custom: { hiddenAutomationChat: true },
    });
    const { threads } = await adapter.list();
    expect(threads[0]?.custom).not.toHaveProperty('hiddenAutomationChat');
  });

  it('returns remoteId chat-1', async () => {
    mockGetChat.mockResolvedValueOnce(FIXTURE);
    const adapter = makeChatsRemoteAdapter(31415);
    const result = await adapter.fetch('chat-1');
    expect(result.remoteId).toBe('chat-1');
  });

  it('returns status regular for an active chat', async () => {
    mockGetChat.mockResolvedValueOnce(FIXTURE);
    const adapter = makeChatsRemoteAdapter(31415);
    const result = await adapter.fetch('chat-1');
    expect(result.status).toBe('regular');
  });
});

// ---------------------------------------------------------------------------
// chats-remote-adapter — fetch rejects a side chat (todo #344, UI rule 2)
// ---------------------------------------------------------------------------

describe('chats-remote-adapter — fetch refuses a side chat', () => {
  it('rejects rather than adopting a temporary chat with a parent', async () => {
    mockGetChat.mockResolvedValueOnce({ ...FIXTURE, temporary: true, parentChatId: 'chat-parent' });
    const adapter = makeChatsRemoteAdapter(31415);
    await expect(adapter.fetch('chat-side-1')).rejects.toThrow(/side chat/i);
  });

  it('still resolves for a plain temporary chat with no parent (todo #346)', async () => {
    mockGetChat.mockResolvedValueOnce({ ...FIXTURE, temporary: true, parentChatId: null });
    const adapter = makeChatsRemoteAdapter(31415);
    await expect(adapter.fetch('chat-1')).resolves.toMatchObject({ remoteId: 'chat-1' });
  });
});

// ---------------------------------------------------------------------------
// chats-remote-adapter — list records every parent's sideChatId into the
// registry (todo #344), so the identity guards recognize it before the next
// event.
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// chats-remote-adapter — rename
// ---------------------------------------------------------------------------

describe('chats-remote-adapter — rename calls renameChat once with correct args', () => {
  it('calls renameChat(31415, chat-1, New title) exactly once', async () => {
    mockRenameChat.mockResolvedValueOnce(FIXTURE);
    const adapter = makeChatsRemoteAdapter(31415);
    await adapter.rename('chat-1', 'New title');
    expect(mockRenameChat).toHaveBeenCalledTimes(1);
    expect(mockRenameChat).toHaveBeenCalledWith(31415, 'chat-1', 'New title');
  });
});

// ---------------------------------------------------------------------------
// chats-remote-adapter — unarchive
// ---------------------------------------------------------------------------

describe('chats-remote-adapter — unarchive calls unarchiveChat once', () => {
  it('calls unarchiveChat(31415, chat-1) exactly once', async () => {
    mockUnarchiveChat.mockResolvedValueOnce(FIXTURE);
    const adapter = makeChatsRemoteAdapter(31415);
    await adapter.unarchive('chat-1');
    expect(mockUnarchiveChat).toHaveBeenCalledTimes(1);
    expect(mockUnarchiveChat).toHaveBeenCalledWith(31415, 'chat-1');
  });
});

// ---------------------------------------------------------------------------
// chats-remote-adapter — archive consumes the staged choice, no prompt, no getChat
//
// The confirm dialog is asked (and can be cancelled) entirely upstream in the
// sidebar row's handler — by the time archive() reaches the adapter, aui has
// already started its optimistic switch, so the adapter never prompts and
// never throws. It only reads whatever the row staged via stageArchiveChoice.
// ---------------------------------------------------------------------------

describe('chats-remote-adapter — archive consumes the staged choice via takeArchiveChoice', () => {
  it('calls archiveChat(31415, chat-1, false) when the staged choice is deleteWorktree:false', async () => {
    mockTakeArchiveChoice.mockReturnValueOnce({ deleteWorktree: false });
    mockArchiveChat.mockResolvedValueOnce(undefined);
    const adapter = makeChatsRemoteAdapter(31415);
    await adapter.archive('chat-1');
    expect(mockArchiveChat).toHaveBeenCalledTimes(1);
    expect(mockArchiveChat).toHaveBeenCalledWith(31415, 'chat-1', false);
  });

  it('calls archiveChat(31415, chat-1, true) when the staged choice is deleteWorktree:true', async () => {
    mockTakeArchiveChoice.mockReturnValueOnce({ deleteWorktree: true });
    mockArchiveChat.mockResolvedValueOnce(undefined);
    const adapter = makeChatsRemoteAdapter(31415);
    await adapter.archive('chat-1');
    expect(mockArchiveChat).toHaveBeenCalledTimes(1);
    expect(mockArchiveChat).toHaveBeenCalledWith(31415, 'chat-1', true);
  });

  it('calls archiveChat(31415, chat-1, false) when nothing was staged (the no-worktree path)', async () => {
    mockTakeArchiveChoice.mockReturnValueOnce(undefined);
    mockArchiveChat.mockResolvedValueOnce(undefined);
    const adapter = makeChatsRemoteAdapter(31415);
    await adapter.archive('chat-1');
    expect(mockArchiveChat).toHaveBeenCalledWith(31415, 'chat-1', false);
  });

  it('calls takeArchiveChoice(chat-1) exactly once', async () => {
    mockTakeArchiveChoice.mockReturnValueOnce({ deleteWorktree: false });
    const adapter = makeChatsRemoteAdapter(31415);
    await adapter.archive('chat-1');
    expect(mockTakeArchiveChoice).toHaveBeenCalledTimes(1);
    expect(mockTakeArchiveChoice).toHaveBeenCalledWith('chat-1');
  });

  it('does not call getChat', async () => {
    mockTakeArchiveChoice.mockReturnValueOnce(undefined);
    const adapter = makeChatsRemoteAdapter(31415);
    await adapter.archive('chat-1');
    expect(mockGetChat).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// chats-remote-adapter — archive/delete route to discardChat for a temporary
// chat (todo #346), read via takeDiscard rather than a getChat round-trip.
// ---------------------------------------------------------------------------

describe('chats-remote-adapter — archive calls discardChat when a discard is staged', () => {
  it('calls discardChat(31415, chat-1) and never archiveChat', async () => {
    mockTakeDiscard.mockReturnValueOnce(true);
    mockDiscardChat.mockResolvedValueOnce(undefined);
    const adapter = makeChatsRemoteAdapter(31415);
    await adapter.archive('chat-1');
    expect(mockDiscardChat).toHaveBeenCalledExactlyOnceWith(31415, 'chat-1');
    expect(mockArchiveChat).not.toHaveBeenCalled();
  });

  it('never consults takeArchiveChoice once a discard is staged', async () => {
    mockTakeDiscard.mockReturnValueOnce(true);
    const adapter = makeChatsRemoteAdapter(31415);
    await adapter.archive('chat-1');
    expect(mockTakeArchiveChoice).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// chats-remote-adapter — delete maps to archiveChat with the staged choice
// ---------------------------------------------------------------------------

describe('chats-remote-adapter — delete consumes the staged choice via takeArchiveChoice', () => {
  it('calls archiveChat(31415, chat-1, true) when the staged choice is deleteWorktree:true', async () => {
    mockTakeArchiveChoice.mockReturnValueOnce({ deleteWorktree: true });
    mockArchiveChat.mockResolvedValueOnce(undefined);
    const adapter = makeChatsRemoteAdapter(31415);
    await adapter.delete('chat-1');
    expect(mockArchiveChat).toHaveBeenCalledTimes(1);
    expect(mockArchiveChat).toHaveBeenCalledWith(31415, 'chat-1', true);
  });

  it('does not call getChat', async () => {
    mockTakeArchiveChoice.mockReturnValueOnce({ deleteWorktree: true });
    const adapter = makeChatsRemoteAdapter(31415);
    await adapter.delete('chat-1');
    expect(mockGetChat).not.toHaveBeenCalled();
  });

  it('calls discardChat when a discard is staged for the deleted chat (todo #346)', async () => {
    mockTakeDiscard.mockReturnValueOnce(true);
    mockDiscardChat.mockResolvedValueOnce(undefined);
    const adapter = makeChatsRemoteAdapter(31415);
    await adapter.delete('chat-1');
    expect(mockDiscardChat).toHaveBeenCalledExactlyOnceWith(31415, 'chat-1');
    expect(mockArchiveChat).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// chats-remote-adapter — the ghost-chat prune's local-only removal short-
// circuit (todo #346): the daemon copy is already gone, so
// delete()/archive() must resolve WITHOUT calling the daemon again.
// ---------------------------------------------------------------------------

describe('chats-remote-adapter — local-only removal never calls the daemon', () => {
  it('resolves delete() without calling discardChat, archiveChat, or getChat', async () => {
    mockTakeLocalOnlyRemoval.mockReturnValueOnce(true);
    const adapter = makeChatsRemoteAdapter(31415);
    await expect(adapter.delete('chat-ghost')).resolves.toBeUndefined();
    expect(mockDiscardChat).not.toHaveBeenCalled();
    expect(mockArchiveChat).not.toHaveBeenCalled();
    expect(mockGetChat).not.toHaveBeenCalled();
  });

  it('never even consults takeDiscard or takeArchiveChoice once staged', async () => {
    mockTakeLocalOnlyRemoval.mockReturnValueOnce(true);
    const adapter = makeChatsRemoteAdapter(31415);
    await adapter.delete('chat-ghost');
    expect(mockTakeDiscard).not.toHaveBeenCalled();
    expect(mockTakeArchiveChoice).not.toHaveBeenCalled();
  });

  it('falls through to the normal archive/discard routing when nothing is staged', async () => {
    mockTakeLocalOnlyRemoval.mockReturnValueOnce(false);
    mockTakeArchiveChoice.mockReturnValueOnce({ deleteWorktree: true });
    mockArchiveChat.mockResolvedValueOnce(undefined);
    const adapter = makeChatsRemoteAdapter(31415);
    await adapter.delete('chat-1');
    expect(mockArchiveChat).toHaveBeenCalledExactlyOnceWith(31415, 'chat-1', true);
  });
});

// ---------------------------------------------------------------------------
// chats-remote-adapter — generateTitle returns empty ReadableStream
// ---------------------------------------------------------------------------

describe('chats-remote-adapter — generateTitle returns an empty ReadableStream', () => {
  it('closes the stream without emitting a title', async () => {
    const adapter = makeChatsRemoteAdapter(31415);
    const result = await adapter.generateTitle('chat-1', []);
    await expect(result.getReader().read()).resolves.toEqual({ done: true, value: undefined });
  });

  it('does not call renameChat or archiveChat', async () => {
    const adapter = makeChatsRemoteAdapter(31415);
    await adapter.generateTitle('chat-1', []);
    expect(mockRenameChat).not.toHaveBeenCalled();
    expect(mockArchiveChat).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// chats-remote-adapter — initialize returns coordinator's id
// ---------------------------------------------------------------------------

describe('chats-remote-adapter — initialize returns the coordinator remoteId', () => {
  it('returns { remoteId: chat-77, externalId: undefined }', async () => {
    mockCreateForLocal.mockResolvedValueOnce({ remoteId: 'chat-77' });
    const adapter = makeChatsRemoteAdapter(31415);
    const result = await adapter.initialize('__LOCALID_z');
    expect(result).toEqual({ remoteId: 'chat-77', externalId: undefined });
  });

  it('calls createForLocal(__LOCALID_z, 31415) exactly once', async () => {
    mockCreateForLocal.mockResolvedValueOnce({ remoteId: 'chat-77' });
    const adapter = makeChatsRemoteAdapter(31415);
    await adapter.initialize('__LOCALID_z');
    expect(mockCreateForLocal).toHaveBeenCalledTimes(1);
    expect(mockCreateForLocal).toHaveBeenCalledWith('__LOCALID_z', 31415);
  });
});

// ---------------------------------------------------------------------------
// chats-remote-adapter — initialize is idempotent against onNew (HIGH-1 race)
//
// Both create seams fire on first send: our onNew AND aui's initialize. onNew
// completing first (the real DOM-driven ordering) settles the coordinator and
// clears the draft, so a LATER initialize must NOT re-create (no second POST,
// no "no draft" throw). It consults the per-thread controller instead.
// ---------------------------------------------------------------------------

describe('chats-remote-adapter — initialize is idempotent with onNew', () => {
  it('returns the controller remoteId WITHOUT calling createForLocal when onNew already created it', async () => {
    // onNew already created + adopted the chat — the controller carries the id.
    fakeControllers.set('__LOCALID_z', makeFakeController('__LOCALID_z', 'chat-77'));

    const adapter = makeChatsRemoteAdapter(31415);
    const result = await adapter.initialize('__LOCALID_z');

    expect(result).toEqual({ remoteId: 'chat-77', externalId: undefined });
    expect(mockCreateForLocal).not.toHaveBeenCalled();
  });

  it('stamps the controller when IT performs the create (so a later onNew skips creating)', async () => {
    // No remote id yet — initialize is the seam that creates.
    mockCreateForLocal.mockResolvedValueOnce({ remoteId: 'chat-77' });

    const adapter = makeChatsRemoteAdapter(31415);
    await adapter.initialize('__LOCALID_z');

    const ctrl = fakeControllers.get('__LOCALID_z');
    expect(ctrl?.setRemoteIdCalls).toEqual(['chat-77']);
  });

  // #275: adopting (not just stamping) is what keeps the first user message
  // visible — the session router switches onto the canonical remote item, and
  // that lookup must land on the SAME controller that holds the optimistic send.
  it('adopts the controller under the remote id so the first-send handoff reuses it', async () => {
    mockCreateForLocal.mockResolvedValueOnce({ remoteId: 'chat-77' });

    const adapter = makeChatsRemoteAdapter(31415);
    await adapter.initialize('__LOCALID_z');

    expect(fakeControllers.get('chat-77')).toBe(fakeControllers.get('__LOCALID_z'));
  });
});
