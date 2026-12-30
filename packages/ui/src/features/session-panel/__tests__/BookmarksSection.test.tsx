import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { BookmarksSection } from '../BookmarksSection';

const data = vi.hoisted(() => ({
  rows: [] as { messageId: string; excerpt: string; turnTime: number }[],
  change: vi.fn(),
  jump: vi.fn().mockResolvedValue('shown'),
}));
vi.mock('@/features/sessions/use-active-identity', () => ({ useActiveIdentity: () => ({ chatId: 'session' }) }));
vi.mock('@/features/turn-bookmarks/use-bookmarks', () => ({
  useBookmarks: () => ({ rows: data.rows, pending: new Set(), change: data.change }),
}));
vi.mock('../activity-source', () => ({ jumpToActivitySource: data.jump }));

beforeEach(() => {
  data.change.mockReset();
  data.rows = [{ messageId: 'old-message', excerpt: 'Draft a menu', turnTime: 1234 }];
});

it('lists a bookmark, jumps by message ID, and removes it from its menu', () => {
  const view = render(<BookmarksSection />);
  const section = screen.getByRole('region', { name: 'Bookmarks' });
  const jumpButton = within(section).getByRole('button', { name: /^Draft a menu/ });
  const time = new Date(data.rows[0]!.turnTime).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  expect(within(jumpButton).getByText(time)).toBeTruthy();
  fireEvent.click(jumpButton);
  expect(data.jump).toHaveBeenCalledWith('session', { messageId: 'old-message' }, expect.any(Function));
  fireEvent.contextMenu(jumpButton);
  const [bookmark] = data.rows.splice(0);
  fireEvent.click(screen.getByRole('menuitem', { name: 'Remove bookmark' }));
  expect(data.change).toHaveBeenCalledWith(bookmark, false);
  view.rerender(<BookmarksSection />);
  expect(screen.queryByRole('region', { name: 'Bookmarks' })).toBeNull();
});

it.each(['Delete', 'Backspace'])('removes a bookmark with %s and hands the focus to the next one', async (key) => {
  const next = { messageId: 'next-message', excerpt: 'Book the train', turnTime: 5678 };
  data.rows = [...data.rows, next];
  const view = render(<BookmarksSection />);
  data.change.mockImplementation(async () => {
    data.rows = [next];
    view.rerender(<BookmarksSection />);
  });
  const [first] = data.rows;
  const row = screen.getByRole('button', { name: /^Draft a menu/ });
  row.focus();
  fireEvent.keyDown(row, { key });
  expect(data.change).toHaveBeenCalledExactlyOnceWith(first, false);
  await waitFor(() => expect(screen.getByRole('button', { name: /^Book the train/ })).toHaveFocus());
});
