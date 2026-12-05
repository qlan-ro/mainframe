import { describe, it, expect, vi } from 'vitest';
import { mockListChats, mockGetChat, FIXTURE, makeChatsRemoteAdapter } from './chats-remote-adapter-fixtures';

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
