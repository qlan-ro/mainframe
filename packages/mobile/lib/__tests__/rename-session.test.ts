import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Alert } from 'react-native';
import type { Chat } from '@qlan-ro/mainframe-types';

const facade = vi.hoisted(() => ({
  setSessionTitle: vi.fn(async (_sessionId: string, title: string) => title.replace(/\s+/g, ' ').trim()),
  disconnect: vi.fn(),
}));
vi.mock('../acp-session', () => ({ connectFacade: vi.fn(async () => facade) }));
vi.mock('../../store/servers', () => ({
  useServersStore: { getState: () => ({ activeId: 'server-1' }) },
  getActiveServerEpoch: () => 1,
}));

import { connectFacade } from '../acp-session';
import { useChatsStore } from '../../store/chats';
import { renameSession } from '../rename-session';

const CHAT = { id: 'c1', title: 'Old title', adapterId: 'codex' } as Chat;
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));
const title = () => useChatsStore.getState().chats[0]!.title;

describe('renameSession', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useChatsStore.setState({ chats: [CHAT] });
  });

  it('shows the trimmed title at once, then the title the daemon stored', async () => {
    renameSession(CHAT, '  New   title  ');

    expect(title()).toBe('New   title');
    await settled();
    expect(connectFacade).toHaveBeenCalledWith('server-1', 'codex', expect.any(Function));
    expect(facade.setSessionTitle).toHaveBeenCalledWith('c1', 'New   title');
    expect(title()).toBe('New title');
    expect(facade.disconnect).toHaveBeenCalled();
  });

  it('rolls back the title when the daemon refuses it', async () => {
    facade.setSessionTitle.mockRejectedValueOnce(new Error('boom'));
    renameSession(CHAT, 'New title');

    expect(title()).toBe('New title');
    await settled();
    expect(title()).toBe('Old title');
    expect(facade.disconnect).toHaveBeenCalled();
  });

  it('says that the name was not saved and offers the typed one again', async () => {
    const alert = vi.spyOn(Alert, 'alert');
    facade.setSessionTitle.mockRejectedValueOnce(new Error('boom'));
    renameSession(CHAT, 'New title');
    await settled();
    expect(alert).toHaveBeenCalledWith('Could not rename session', 'boom', expect.any(Array));
    alert.mock.calls[0]![2]!.find(({ text }) => text === 'Try again')!.onPress!();
    await settled();
    expect(title()).toBe('New title');
  });

  it.each([
    ['blank', '   '],
    ['unchanged', 'Old title'],
  ])('does nothing when the title is %s', (_name, next) => {
    renameSession(CHAT, next);
    expect(connectFacade).not.toHaveBeenCalled();
    expect(title()).toBe('Old title');
  });
});
