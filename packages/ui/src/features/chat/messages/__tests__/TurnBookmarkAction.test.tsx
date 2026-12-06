import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { TurnBookmarkButton, useTurnBookmarkAction } from '../TurnBookmarkAction';

const data = vi.hoisted(() => {
  const bookmark = { messageId: 'm1', excerpt: 'Draft a menu', turnTime: 1234 };
  return { bookmark, rows: [] as (typeof bookmark)[], change: vi.fn(), read: vi.fn(), text: ' Draft a menu ' };
});
vi.mock('@/features/turn-bookmarks/use-bookmarks', () => ({
  useBookmarks: () => ({
    rows: data.rows,
    pending: new Set(),
    change: data.change,
    ready: true,
    read: () => ({ rows: data.rows, pending: new Set(), ready: true }),
  }),
}));
vi.mock('../turn/transcript-scope', () => ({ useTranscriptScope: () => ({ chatId: 'session', ancestors: [] }) }));
vi.mock('../../view-model/message-data', () => {
  const first = { id: 'm1', role: 'assistant', content: [] };
  const prompt = () => ({
    id: 'prompt',
    role: 'user',
    content: [{ type: 'text', text: data.text }],
    createdAt: new Date(1234),
  });
  return {
    useMessageSelector: (select: (message: unknown) => unknown) =>
      select({ ...first, metadata: { custom: { mainframe: { turn: { id: 'turn:m1' } } } } }),
    useThreadMessagesReader: () => () => data.read() ?? [first, prompt()],
  };
});
vi.mock('@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message', () => ({
  messageMeta: () => ({ turn: { id: 'turn:m1' } }),
}));

function Action() {
  const action = useTurnBookmarkAction();
  return <TooltipProvider>{action && <TurnBookmarkButton action={action} />}</TooltipProvider>;
}

it('toggles the same first message ID and exposes its pressed state', () => {
  data.rows = [];
  data.read.mockClear();
  const view = render(<Action />);
  const button = screen.getByRole('button', { name: 'Bookmark turn' });
  expect(button.getAttribute('aria-pressed')).toBe('false');
  expect(data.read).not.toHaveBeenCalled();
  fireEvent.click(button);
  expect(data.change).toHaveBeenLastCalledWith(data.bookmark, true);
  data.rows.push(data.bookmark);
  view.rerender(<Action />);
  expect(button.getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(button);
  expect(data.change).toHaveBeenLastCalledWith(data.bookmark, false);
});

it.each([
  ['  ' + '🍎'.repeat(181), '🍎'.repeat(180)],
  ['  \n  ', 'Bookmarked turn'],
])('saves a bounded excerpt or a fallback', (text, excerpt) => {
  data.rows = [];
  data.text = text;
  render(<Action />);
  fireEvent.click(screen.getByRole('button', { name: 'Bookmark turn' }));
  expect(data.change).toHaveBeenLastCalledWith({ ...data.bookmark, excerpt }, true);
});

it('ignores a saved action when the bookmark changed while the sheet was open', () => {
  data.rows = [];
  data.change.mockClear();
  render(<Action />);
  data.rows = [data.bookmark];
  fireEvent.click(screen.getByRole('button', { name: 'Bookmark turn' }));
  expect(data.change).not.toHaveBeenCalled();
});
