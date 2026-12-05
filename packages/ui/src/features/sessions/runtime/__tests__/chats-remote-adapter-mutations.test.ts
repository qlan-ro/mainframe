import { describe, it, expect, vi } from 'vitest';
import {
  mockGetChat,
  mockRenameChat,
  mockArchiveChat,
  mockDiscardChat,
  mockUnarchiveChat,
  mockTakeArchiveChoice,
  mockTakeDiscard,
  mockTakeLocalOnlyRemoval,
  FIXTURE,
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

describe('chats-remote-adapter — rename calls renameChat once with correct args', () => {
  it('calls renameChat(31415, chat-1, New title) exactly once', async () => {
    mockRenameChat.mockResolvedValueOnce(FIXTURE);
    const adapter = makeChatsRemoteAdapter(31415);
    await adapter.rename('chat-1', 'New title');
    expect(mockRenameChat).toHaveBeenCalledTimes(1);
    expect(mockRenameChat).toHaveBeenCalledWith(31415, 'chat-1', 'New title');
  });
});

describe('chats-remote-adapter — unarchive calls unarchiveChat once', () => {
  it('calls unarchiveChat(31415, chat-1) exactly once', async () => {
    mockUnarchiveChat.mockResolvedValueOnce(FIXTURE);
    const adapter = makeChatsRemoteAdapter(31415);
    await adapter.unarchive('chat-1');
    expect(mockUnarchiveChat).toHaveBeenCalledTimes(1);
    expect(mockUnarchiveChat).toHaveBeenCalledWith(31415, 'chat-1');
  });
});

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
