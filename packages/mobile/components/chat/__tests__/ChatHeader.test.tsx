import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import type { Chat } from '@qlan-ro/mainframe-types';

vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock('lucide-react-native', () => {
  const Icon = () => null;
  return { ChevronLeft: Icon, Search: Icon };
});
vi.mock('expo-router', () => ({ router: { push: vi.fn(), dismissTo: vi.fn() } }));
vi.mock('../ChatWorktreeLine', () => ({ ChatWorktreeLine: () => null }));
vi.mock('../../ui/spin', () => ({ Spin: () => null }));

import { router } from 'expo-router';
import { ChatHeader } from '../ChatHeader';

const chat = { id: 'c1', title: 'can you audit my disk usage, i want to clean up', projectId: 'p1' } as unknown as Chat;

describe('ChatHeader', () => {
  it.each([true, false])('keeps the title centred whether find is offered (%s)', (search) => {
    const { getByTestId } = render(
      <ChatHeader chat={chat} isWorking={false} onSearch={search ? () => {} : undefined} />,
    );
    const title = getByTestId('chat-header-title');
    expect(title.previousElementSibling).toHaveStyle({ width: '44px' });
    expect(title.nextElementSibling).toHaveStyle({ width: '44px' });
  });

  it('offers find in chat in place of the sandbox shortcut', () => {
    const onSearch = vi.fn();
    render(<ChatHeader chat={chat} isWorking={false} onSearch={onSearch} />);
    fireEvent.click(screen.getByRole('button', { name: 'Find in chat' }));
    expect(onSearch).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button', { name: 'Sandbox' })).toBeNull();
  });

  it('counts the open files, shows them, and goes back to the chat before leaving it', () => {
    const setOpen = vi.fn();
    const header = (open: boolean, tabs: number) => (
      <ChatHeader chat={chat} isWorking={false} onSearch={() => {}} workspace={{ open, tabs, setOpen }} />
    );
    const { getByTestId, rerender } = render(header(false, 0));
    expect(screen.queryByTestId('chat-header-workspace')).toBeNull();
    rerender(header(false, 2));
    const title = getByTestId('chat-header-title');
    expect(title.previousElementSibling).toHaveStyle({ width: '88px' });
    expect(title.nextElementSibling).toHaveStyle({ width: '88px' });
    fireEvent.click(screen.getByRole('button', { name: 'Workspace, 2 open files' }));
    expect(setOpen).toHaveBeenLastCalledWith(true);

    rerender(header(true, 1));
    fireEvent.click(screen.getByRole('button', { name: 'Back to chat' }));
    expect(setOpen).toHaveBeenLastCalledWith(false);
    expect(router.dismissTo).not.toHaveBeenCalled();
    rerender(header(false, 1));
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(router.dismissTo).toHaveBeenCalledOnce();
  });
});
