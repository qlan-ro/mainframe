import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Chat } from '@qlan-ro/mainframe-types';

vi.mock('../api', () => ({ forkChat: vi.fn() }));
vi.mock('../../store/toast', () => ({ showToast: vi.fn() }));

import { forkChat } from '../api';
import { showToast } from '../../store/toast';
import { useChatsStore } from '../../store/chats';
import { canForkChat, forkChatAt } from '../fork-chat';

const chat = { id: 'c1', adapterId: 'claude', projectId: 'p1' } as Chat;
const forked = { id: 'c2', adapterId: 'claude', projectId: 'p1' } as Chat;

beforeEach(() => {
  vi.mocked(forkChat).mockReset();
  vi.mocked(showToast).mockClear();
  useChatsStore.setState({ chats: [chat] });
});

describe('canForkChat', () => {
  const adapters = (fork?: boolean) => [{ id: 'claude', name: 'Claude', available: true, capabilities: { fork } }];

  it('needs the adapter to advertise fork, which a daemon without the route never does', () => {
    expect(canForkChat(adapters(true), chat)).toBe(true);
    expect(canForkChat(adapters(false), chat)).toBe(false);
    expect(canForkChat(adapters(undefined), chat)).toBe(false);
    expect(canForkChat([{ id: 'claude', name: 'Claude', available: true }], chat)).toBe(false);
  });

  it('refuses temporary and no-project chats and a missing chat', () => {
    expect(canForkChat(adapters(true), { ...chat, temporary: true } as Chat)).toBe(false);
    expect(canForkChat(adapters(true), { ...chat, noProject: true } as Chat)).toBe(false);
    expect(canForkChat(adapters(true), undefined)).toBe(false);
  });
});

describe('forkChatAt', () => {
  it('cuts before the named message and adds the new chat to the store', async () => {
    vi.mocked(forkChat).mockResolvedValue(forked);

    const result = await forkChatAt('c1', { kind: 'before', messageId: 'u2' });

    expect(forkChat).toHaveBeenCalledWith('c1', { fromMessageId: 'u2' });
    expect(result).toBe(forked);
    expect(useChatsStore.getState().chats.map((c) => c.id)).toEqual(['c2', 'c1']);
  });

  it('forks the whole chat without a body when the point is the current end', async () => {
    vi.mocked(forkChat).mockResolvedValue(forked);

    await forkChatAt('c1', { kind: 'current' });

    expect(forkChat).toHaveBeenCalledWith('c1', undefined);
  });

  it('reports the daemon refusal and returns nothing', async () => {
    vi.mocked(forkChat).mockRejectedValue(new Error("This chat's transcript is missing"));

    expect(await forkChatAt('c1', { kind: 'current' })).toBeNull();
    expect(showToast).toHaveBeenCalledWith("Could not fork: This chat's transcript is missing");
  });
});
