import { describe, it, expect, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import type { Chat } from '@qlan-ro/mainframe-types';

vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
const api = vi.hoisted(() => ({ archiveChat: vi.fn() }));
vi.mock('../../../lib/api', () => api);
import { useChatsStore } from '../../../store/chats';
import { useToastStore } from '../../../store/toast';
const nav = vi.hoisted(() => ({ back: vi.fn(), canGoBack: () => true, dismissTo: vi.fn() }));
vi.mock('expo-router', () => ({ router: nav, usePathname: () => '/chat' }));
vi.mock('expo-blur', () => ({ BlurView: ({ children }: { children: React.ReactNode }) => children }));
vi.mock('../../sessions/RenameSessionSheet', () => ({ RenameSessionSheet: () => null }));
vi.mock('../ChatWorktreeLine', () => ({ ChatWorktreeLine: () => null }));
vi.mock('../../ui/spin', () => ({ Spin: () => null }));

import { ArchiveWorktreeSheet } from '../../sessions/ArchiveWorktreeSheet';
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

  it('goes back to the conversation a session was opened from, and to the list otherwise', () => {
    const { rerender } = render(<ChatHeader chat={chat} isWorking={false} fromChat />);
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(nav.back).toHaveBeenCalledOnce();
    expect(nav.dismissTo).not.toHaveBeenCalled();
    rerender(<ChatHeader chat={chat} isWorking={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(nav.dismissTo).toHaveBeenCalledExactlyOnceWith('/(tabs)/sessions');
  });

  it('opens find from the session menu', () => {
    const onSearch = vi.fn();
    render(<ChatHeader chat={chat} isWorking={false} onSearch={onSearch} />);
    fireEvent.click(screen.getByRole('button', { name: 'Session menu' }));
    expect(screen.getByText('Open in sandbox')).toBeVisible();
    fireEvent.click(screen.getByText('Find in chat'));
    expect(onSearch).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button', { name: 'Sandbox' })).toBeNull();
  });
});

function archive(worktreePath?: string) {
  nav.dismissTo.mockClear();
  useToastStore.setState(useToastStore.getInitialState(), true);
  useChatsStore.getState().focusChat(chat.id);
  render(
    <>
      <ChatHeader chat={{ ...chat, worktreePath }} isWorking={false} />
      <ArchiveWorktreeSheet />
    </>,
  );
  fireEvent.click(screen.getByText('•••'));
  fireEvent.click(screen.getByText('Archive'));
}

it('leaves the next chat open when an archive finishes', async () => {
  api.archiveChat.mockResolvedValueOnce({ worktree: null });
  archive();
  useChatsStore.getState().focusChat('other');
  await act(async () => {});
  expect(useToastStore.getState().message).toBe('Session archived');
  expect(nav.dismissTo).not.toHaveBeenCalled();
});

it.each([
  { remove: false, result: null, undo: true },
  { remove: true, result: 'removed', undo: false },
  { remove: true, result: 'branch_kept', undo: false },
  { remove: true, result: 'uncommitted_changes', undo: true },
])('archives a worktree with remove=$remove and result=$result', async ({ remove, result, undo }) => {
  api.archiveChat.mockResolvedValueOnce({ worktree: result });
  archive('/example');
  const box = screen.getByRole('checkbox');
  if (remove) fireEvent.click(box);
  await act(async () => {
    fireEvent.click(screen.getByText(remove ? 'Archive and delete' : 'Archive'));
  });
  expect(api.archiveChat).toHaveBeenLastCalledWith(chat.id, remove);
  expect(Boolean(useToastStore.getState().undo)).toBe(undo);
  expect(nav.dismissTo).toHaveBeenCalledOnce();
});
