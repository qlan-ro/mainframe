import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { TurnBookmarkButton, useTurnBookmarkAction } from '../TurnBookmarkAction';

const data = vi.hoisted(() => {
  const bookmark = { messageId: 'm1', excerpt: 'Draft a menu', turnTime: 1234 };
  return { bookmark, rows: [] as (typeof bookmark)[], change: vi.fn() };
});
vi.mock('@/features/turn-bookmarks/use-bookmarks', () => ({
  useBookmarks: () => ({ rows: data.rows, pending: new Set(), change: data.change, ready: true }),
}));
vi.mock('../turn/transcript-scope', () => ({ useTranscriptScope: () => ({ chatId: 'session', ancestors: [] }) }));
vi.mock('../../view-model/message-data', () => {
  const first = {
    id: 'm1',
    content: [{ type: 'text', text: ' Draft a menu ' }],
    createdAt: new Date(1234),
  };
  return {
    useMessageSelector: (select: (message: unknown) => unknown) =>
      select({ ...first, metadata: { custom: { mainframe: { turn: { id: 'turn:m1' } } } } }),
    useThreadMessagesSelector: (select: (messages: unknown[]) => unknown) => select([first]),
  };
});
vi.mock('../../view-model/transcript-message', () => ({ messageMeta: () => ({ turn: { id: 'turn:m1' } }) }));

function Action() {
  const action = useTurnBookmarkAction();
  return <TooltipProvider>{action && <TurnBookmarkButton action={action} />}</TooltipProvider>;
}

it('toggles the same first message ID and exposes its pressed state', () => {
  const view = render(<Action />);
  const button = screen.getByRole('button', { name: 'Bookmark turn' });
  expect(button.getAttribute('aria-pressed')).toBe('false');
  fireEvent.click(button);
  expect(data.change).toHaveBeenLastCalledWith(data.bookmark, true);
  data.rows.push(data.bookmark);
  view.rerender(<Action />);
  expect(button.getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(button);
  expect(data.change).toHaveBeenLastCalledWith(data.bookmark, false);
});
