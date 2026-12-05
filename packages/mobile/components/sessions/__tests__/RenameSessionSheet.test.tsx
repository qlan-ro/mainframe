import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import React from 'react';
import type { Chat } from '@qlan-ro/mainframe-types';

vi.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));
vi.mock('../../ui/sheet', () => ({
  Sheet: ({ visible, children, testID }: { visible: boolean; children?: React.ReactNode; testID?: string }) =>
    visible ? React.createElement('div', { 'data-testid': testID }, children) : null,
  SheetTitle: ({ title, testID }: { title: string; testID?: string }) =>
    React.createElement('div', { 'data-testid': testID }, title),
}));
vi.mock('../../../lib/rename-session', () => ({ renameSession: vi.fn() }));

import { renameSession } from '../../../lib/rename-session';
import { RenameSessionSheet } from '../RenameSessionSheet';

const CHAT = { id: 'c1', title: 'Fix login bug' } as Chat;

describe('RenameSessionSheet', () => {
  beforeEach(() => {
    vi.mocked(renameSession).mockClear();
  });

  it('pre-fills the input with the chat title', () => {
    const { getByTestId } = render(<RenameSessionSheet visible chat={CHAT} onClose={vi.fn()} />);
    expect((getByTestId('rename-session-sheet-input') as unknown as HTMLInputElement).value).toBe('Fix login bug');
  });

  it('calls renameSession with the edited title and closes on Save', () => {
    const onClose = vi.fn();
    const { getByTestId } = render(<RenameSessionSheet visible chat={CHAT} onClose={onClose} />);
    fireEvent.change(getByTestId('rename-session-sheet-input'), { target: { value: 'New title' } });
    fireEvent.click(getByTestId('rename-session-sheet-save'));
    expect(renameSession).toHaveBeenCalledWith(CHAT, 'New title');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('renders nothing when there is no target chat', () => {
    const { queryByTestId } = render(<RenameSessionSheet visible chat={null} onClose={vi.fn()} />);
    expect(queryByTestId('rename-session-sheet-input')).toBeNull();
  });
});
