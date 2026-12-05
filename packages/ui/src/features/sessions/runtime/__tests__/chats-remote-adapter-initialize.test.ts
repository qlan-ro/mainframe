import { fakeControllers, makeFakeController, type FakeController } from './chats-remote-adapter-controllers';
import { describe, it, expect, vi } from 'vitest';
import {
  mockRenameChat,
  mockArchiveChat,
  mockCreateForLocal,
  makeChatsRemoteAdapter,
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

vi.mock('../chat-controller-registry', async () => {
  const { fakeControllers, makeFakeController } = await import('./chats-remote-adapter-controllers');
  return {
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
  };
});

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
