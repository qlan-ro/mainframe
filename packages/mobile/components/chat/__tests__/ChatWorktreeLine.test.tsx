import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import React from 'react';
import type { Chat } from '@qlan-ro/mainframe-types';
import { ChatWorktreeLine } from '../ChatWorktreeLine';

describe('ChatWorktreeLine', () => {
  it('shows the worktree directory and branch', () => {
    const chat = { worktreePath: '/p/.worktrees/fix-bug', branchName: 'fix/bug' } as Chat;
    const { getByTestId } = render(<ChatWorktreeLine chat={chat} />);
    expect(getByTestId('chat-header-worktree').textContent).toBe('fix-bug · fix/bug');
  });

  it('renders nothing for a main-checkout chat', () => {
    const { queryByTestId } = render(<ChatWorktreeLine chat={{ branchName: 'main' } as Chat} />);
    expect(queryByTestId('chat-header-worktree')).toBeNull();
  });
});
