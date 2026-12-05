import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import React from 'react';
import type { Chat } from '@qlan-ro/mainframe-types';

vi.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock('expo-blur', () => ({ BlurView: ({ children }: { children: React.ReactNode }) => children }));
vi.mock('lucide-react-native', () => {
  const Icon = () => null;
  return { ChevronLeft: Icon, Play: Icon, Search: Icon };
});
vi.mock('expo-router', () => ({ router: { push: vi.fn(), dismissTo: vi.fn() } }));
vi.mock('../ChatWorktreeLine', () => ({ ChatWorktreeLine: () => null }));
vi.mock('../../ui/spin', () => ({ Spin: () => null }));

import { ChatHeader, titleInset } from '../ChatHeader';

const chat = { id: 'c1', title: 'can you audit my disk usage, i want to clean up', projectId: 'p1' } as unknown as Chat;

function titleStyle(container: HTMLElement): Record<string, unknown> {
  const el = container.querySelector('[data-testid="chat-header-title"]') as HTMLElement;
  return { left: el.style.left, right: el.style.right };
}

describe('titleInset', () => {
  it('keeps the original 52pt inset for a single trailing button', () => {
    expect(titleInset(1)).toBe(52);
  });

  it('clears both trailing buttons when search is shown', () => {
    // 10 bar padding + 4 cluster padding + 30 + 8 + 30, plus breathing room.
    expect(titleInset(2)).toBe(90);
  });
});

describe('ChatHeader title', () => {
  it('insets the title symmetrically past the search and sandbox buttons', () => {
    const { container } = render(<ChatHeader chat={chat} isWorking={false} onSearch={() => {}} />);
    expect(titleStyle(container)).toEqual({ left: '90px', right: '90px' });
  });

  it('uses the narrower inset when only the sandbox button shows', () => {
    const { container } = render(<ChatHeader chat={chat} isWorking={false} />);
    expect(titleStyle(container)).toEqual({ left: '52px', right: '52px' });
  });
});
