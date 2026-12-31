import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import type { Chat, Project } from '@qlan-ro/mainframe-types';

vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock('../../../lib/api', () => ({}));
const nav = vi.hoisted(() => ({ back: vi.fn(), canGoBack: () => true, dismissTo: vi.fn() }));
vi.mock('expo-router', () => ({ router: nav, usePathname: () => '/chat' }));
vi.mock('expo-blur', () => ({ BlurView: ({ children }: { children: React.ReactNode }) => children }));
vi.mock('../../sessions/RenameSessionSheet', () => ({ RenameSessionSheet: () => null }));
vi.mock('../ChatWorktreeLine', () => ({ ChatWorktreeLine: () => null }));
vi.mock('../../ui/spin', () => ({ Spin: () => null }));

import { OpenedConversation } from '../../conversations/OpenedConversation';
import { ChatHeader } from '../ChatHeader';
import { useBots } from '../../../lib/bot-names';
import { useChatsStore } from '../../../store/chats';
import { useProjectsStore } from '../../../store/projects';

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

it.each([
  { name: 'read-only', readOnly: true, shared: false },
  { name: 'live-shared', readOnly: false, shared: true },
])('offers only Find for a $name session opened through Projects', ({ readOnly, shared }) => {
  const session = { project: 'Garden', projectId: chat.projectId, chatId: chat.id, worker: 'Studio' };
  render(
    <OpenedConversation.Provider value={{ subtitle: 'Garden · Studio', session }}>
      <ChatHeader chat={chat} readOnly={readOnly} shared={shared} isWorking={false} onSearch={() => {}} />
    </OpenedConversation.Provider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Session menu' }));
  expect(screen.getByText('Find in chat')).toBeVisible();
  expect(screen.queryByText('Rename')).toBeNull();
  expect(screen.queryByText('Archive')).toBeNull();
});

it('names the coordinator a task belongs to with its project', () => {
  const lead = { id: 'lead', title: 'Coordinator', projectId: 'p1' } as Chat;
  const task = { ...chat, parentChatId: 'lead', delegation: { taskId: 't1' } } as unknown as Chat;
  useChatsStore.setState({ chats: [lead, task] });
  useProjectsStore.setState({ projects: [{ id: 'p1', name: 'Northwind' } as Project] });
  useBots.setState({ bots: new Map([['lead', { name: 'Coordinator', coordinator: true }]]) });
  render(<ChatHeader chat={task} isWorking={false} openedTask />);
  expect(screen.getByTestId('chat-header-parent')).toHaveTextContent('in Northwind / Coordinator');
});
