import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { TurnBookmarkButton, useTurnBookmarkAction } from '../TurnBookmarkAction';

const data = vi.hoisted(() => ({ rows: [] as object[], change: vi.fn(), read: vi.fn(), text: '' }));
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
  const metadata = { custom: { mainframe: { turn: { id: 'turn:m1' } } } };
  const first = { id: 'm1', role: 'assistant', content: [], metadata };
  const prompt = () => ({
    id: 'prompt',
    role: 'user',
    content: [{ type: 'text', text: data.text }],
    createdAt: new Date(1234),
    metadata,
  });
  return {
    useMessageSelector: (select: (message: unknown) => unknown) => select(first),
    useThreadMessagesReader: () => () => {
      data.read();
      return [first, prompt()];
    },
  };
});

function Action() {
  const action = useTurnBookmarkAction();
  return <TooltipProvider>{action && <TurnBookmarkButton action={action} />}</TooltipProvider>;
}
const button = () => screen.getByRole('button', { name: 'Bookmark turn' });

beforeEach(() => {
  data.rows = [];
  data.change.mockClear();
  data.read.mockClear();
});

it.each([
  [' Draft a  menu ', 'Draft a menu'],
  ['  ' + '🍎'.repeat(181), '🍎'.repeat(180)],
  ['  \n  ', 'Bookmarked turn'],
])('saves the turn’s first message with a bounded excerpt of “%s”', (text, excerpt) => {
  data.text = text;
  render(<Action />);
  expect(button()).toHaveAttribute('aria-pressed', 'false');
  // The thread's messages are read on demand, not on every render.
  expect(data.read).not.toHaveBeenCalled();
  fireEvent.click(button());
  expect(data.change).toHaveBeenCalledExactlyOnceWith({ messageId: 'm1', excerpt, turnTime: 1234 }, true);
});

it('removes a saved bookmark, but ignores a click on a state that changed since it was drawn', () => {
  const bookmark = { messageId: 'm1', excerpt: 'Draft a menu', turnTime: 1234 };
  const view = render(<Action />);
  data.rows = [bookmark];
  fireEvent.click(button());
  expect(data.change).not.toHaveBeenCalled();
  view.rerender(<Action />);
  expect(button()).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(button());
  expect(data.change).toHaveBeenCalledExactlyOnceWith(bookmark, false);
});
