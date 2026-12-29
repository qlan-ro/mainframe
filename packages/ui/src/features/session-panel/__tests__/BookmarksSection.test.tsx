import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { BookmarksSection } from '../BookmarksSection';

const data = vi.hoisted(() => ({
  rows: [{ messageId: 'old-message', excerpt: 'Draft a menu', turnTime: 1234 }],
  change: vi.fn(),
  jump: vi.fn().mockResolvedValue('shown'),
}));
vi.mock('@/features/sessions/use-active-identity', () => ({ useActiveIdentity: () => ({ chatId: 'session' }) }));
vi.mock('@/features/turn-bookmarks/use-bookmarks', () => ({
  useBookmarks: () => ({ rows: data.rows, pending: new Set(), change: data.change }),
}));
vi.mock('../activity-source', () => ({ jumpToActivitySource: data.jump }));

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
