import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Chat } from '@qlan-ro/mainframe-types';

vi.mock('../api', () => ({ getChatSegments: vi.fn(), switchChatProvider: vi.fn() }));
vi.mock('../../store/toast', () => ({ showToast: vi.fn() }));

import { getChatSegments, switchChatProvider } from '../api';
import { showToast } from '../../store/toast';
import { useChatsStore } from '../../store/chats';
import { switchProviderWithConfirm } from '../switch-provider';

const REQUEST = { chatId: 'c1', fromName: 'Claude', toAdapterId: 'codex', toName: 'Codex', model: 'gpt-5.5' };
const chat = (adapterId: string) => ({ id: 'c1', adapterId, projectId: 'p1' }) as Chat;

beforeEach(() => {
  vi.mocked(getChatSegments).mockReset().mockResolvedValue([]);
  vi.mocked(switchChatProvider).mockReset();
  vi.mocked(showToast).mockClear();
  useChatsStore.setState({ chats: [chat('claude')] });
});

describe('switchProviderWithConfirm', () => {
  it('asks first, then switches and adopts the chat the daemon answers with', async () => {
    vi.mocked(switchChatProvider).mockResolvedValue(chat('codex'));
    const confirm = vi.fn().mockResolvedValue(true);

    await switchProviderWithConfirm(REQUEST, confirm);

    expect(confirm).toHaveBeenCalledWith({
      title: 'Continue this chat in Codex?',
      body: "Claude's session stops here. Your next message goes to Codex, along with up to ~16k tokens of this chat's history, so it can pick up where Claude left off.",
      confirmLabel: 'Switch to Codex',
    });
    expect(switchChatProvider).toHaveBeenCalledWith('c1', { adapterId: 'codex', model: 'gpt-5.5' });
    expect(useChatsStore.getState().chats[0]!.adapterId).toBe('codex');
  });

  it('words the question as going back when the provider already ran in this chat', async () => {
    vi.mocked(getChatSegments).mockResolvedValue([
      {
        id: 's1',
        adapterId: 'codex',
        nativeSessionId: 'ns_1',
        borrowed: false,
        ordinal: 0,
        kind: 'initial',
        model: null,
        turnCount: 0,
        totalCost: 0,
        totalTokensInput: 0,
        totalTokensOutput: 0,
        createdAt: '2026-01-01T00:00:00Z',
        closedAt: null,
        handoff: null,
      },
    ]);
    vi.mocked(switchChatProvider).mockResolvedValue(chat('codex'));
    const confirm = vi.fn().mockResolvedValue(true);

    await switchProviderWithConfirm(REQUEST, confirm);

    expect(confirm.mock.calls[0]![0].title).toBe('Go back to Codex?');
  });

  it('still asks when the segments cannot be read', async () => {
    vi.mocked(getChatSegments).mockRejectedValue(new Error('offline'));
    const confirm = vi.fn().mockResolvedValue(false);

    await switchProviderWithConfirm(REQUEST, confirm);

    expect(confirm.mock.calls[0]![0].title).toBe('Continue this chat in Codex?');
  });

  it('changes nothing when declined', async () => {
    await switchProviderWithConfirm(REQUEST, vi.fn().mockResolvedValue(false));

    expect(switchChatProvider).not.toHaveBeenCalled();
    expect(useChatsStore.getState().chats[0]!.adapterId).toBe('claude');
  });

  it('shows the daemon refusal and leaves the chat alone', async () => {
    vi.mocked(switchChatProvider).mockRejectedValue(
      new Error('Send or cancel queued messages before switching providers'),
    );

    await switchProviderWithConfirm(REQUEST, vi.fn().mockResolvedValue(true));

    expect(showToast).toHaveBeenCalledWith(
      'Could not switch provider: Send or cancel queued messages before switching providers',
    );
    expect(useChatsStore.getState().chats[0]!.adapterId).toBe('claude');
  });
});
