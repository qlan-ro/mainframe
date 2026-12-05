import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Chat } from '@qlan-ro/mainframe-types';

vi.mock('../api', () => ({ renameChat: vi.fn() }));

import { renameChat } from '../api';
import { useChatsStore } from '../../store/chats';
import { renameSession } from '../rename-session';

const CHAT = { id: 'c1', title: 'Old title' } as Chat;

describe('renameSession', () => {
  beforeEach(() => {
    vi.mocked(renameChat).mockClear();
    useChatsStore.setState({ chats: [CHAT] });
  });

  it('optimistically updates the title and calls the API with the trimmed value', async () => {
    vi.mocked(renameChat).mockResolvedValue(CHAT);
    renameSession(CHAT, '  New title  ');

    expect(useChatsStore.getState().chats[0]!.title).toBe('New title');
    expect(renameChat).toHaveBeenCalledWith('c1', 'New title');
  });

  it('rolls back the title when the API call fails', async () => {
    vi.mocked(renameChat).mockRejectedValue(new Error('boom'));
    renameSession(CHAT, 'New title');

    expect(useChatsStore.getState().chats[0]!.title).toBe('New title');
    await new Promise((r) => setTimeout(r, 0));
    expect(useChatsStore.getState().chats[0]!.title).toBe('Old title');
  });

  it('does nothing when the trimmed title is blank', () => {
    renameSession(CHAT, '   ');
    expect(renameChat).not.toHaveBeenCalled();
    expect(useChatsStore.getState().chats[0]!.title).toBe('Old title');
  });

  it('does nothing when the title is unchanged', () => {
    renameSession(CHAT, 'Old title');
    expect(renameChat).not.toHaveBeenCalled();
  });
});
