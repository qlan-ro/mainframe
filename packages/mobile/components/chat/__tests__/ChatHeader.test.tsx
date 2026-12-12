import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import React from 'react';
import type { Chat } from '@qlan-ro/mainframe-types';

vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock('lucide-react-native', () => {
  const Icon = () => null;
  return { ChevronLeft: Icon, Play: Icon, Search: Icon };
});
vi.mock('expo-router', () => ({ router: { push: vi.fn(), dismissTo: vi.fn() } }));
vi.mock('../ChatWorktreeLine', () => ({ ChatWorktreeLine: () => null }));
vi.mock('../../ui/spin', () => ({ Spin: () => null }));

import { ChatHeader } from '../ChatHeader';

const chat = { id: 'c1', title: 'can you audit my disk usage, i want to clean up', projectId: 'p1' } as unknown as Chat;

describe('ChatHeader title', () => {
  it.each([
    [true, 88],
    [false, 44],
  ])('balances the title with search visibility %s', (search, width) => {
    const { getByTestId } = render(
      <ChatHeader chat={chat} isWorking={false} onSearch={search ? () => {} : undefined} />,
    );
    const title = getByTestId('chat-header-title');
    expect(title.previousElementSibling).toHaveStyle({ width: `${width}px` });
    expect(title.nextElementSibling).toHaveStyle({ width: `${width}px` });
  });
});
