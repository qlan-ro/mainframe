import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Chat } from '@qlan-ro/mainframe-types';

vi.mock('../api', () => ({ switchChatProvider: vi.fn() }));
vi.mock('../../store/toast', () => ({ showToast: vi.fn() }));

import { switchChatProvider } from '../api';
import { showToast } from '../../store/toast';
import { useChatsStore } from '../../store/chats';
import { switchProvider } from '../switch-provider';

const chat = (adapterId: string) => ({ id: 'c1', adapterId, projectId: 'p1' }) as Chat;

beforeEach(() => {
  vi.mocked(switchChatProvider).mockReset();
  vi.mocked(showToast).mockClear();
  useChatsStore.setState({ chats: [chat('claude')] });
});

describe('switchProvider', () => {
  it('adopts the chat the daemon answers with', async () => {
    vi.mocked(switchChatProvider).mockResolvedValue(chat('codex'));

    await switchProvider('c1', 'codex', 'gpt-5.5');

    expect(switchChatProvider).toHaveBeenCalledWith('c1', { adapterId: 'codex', model: 'gpt-5.5' });
    expect(useChatsStore.getState().chats[0]!.adapterId).toBe('codex');
  });

  it('shows the daemon refusal and leaves the chat alone', async () => {
    vi.mocked(switchChatProvider).mockRejectedValue(
      new Error('Send or cancel queued messages before switching providers'),
    );

    await switchProvider('c1', 'codex', 'gpt-5.5');

    expect(showToast).toHaveBeenCalledWith(
      'Could not switch provider: Send or cancel queued messages before switching providers',
    );
    expect(useChatsStore.getState().chats[0]!.adapterId).toBe('claude');
  });
});
