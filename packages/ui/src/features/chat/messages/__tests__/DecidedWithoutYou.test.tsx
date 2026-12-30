import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { DecidedAlone } from '@qlan-ro/mainframe-types';
import { beforeEach, expect, it, vi } from 'vitest';
import { changeDecision } from '@/lib/api/chats';
import { DecidedWithoutYou } from '../DecidedWithoutYou';

const chat = vi.hoisted(() => ({ decided: [] as object[], detached: undefined as object | undefined }));
vi.mock('@/lib/api/chats', () => ({ changeDecision: vi.fn(async () => {}) }));
vi.mock('../../runtime/chat-extras', () => ({
  useChatExtrasSelector: (select: (extras: object) => unknown) =>
    select({
      port: 1,
      state: { chatId: 'c1', chatConfig: { decidedAlone: chat.decided }, historyWindow: { detached: chat.detached } },
    }),
}));

const ORPHANS: DecidedAlone = {
  id: 'q1-0',
  question: 'What happens to invoices without a customer?',
  answers: ['Keep them'],
  options: [{ label: 'Keep them' }, { label: 'Leave them in the old table' }],
  at: 1,
};
const NAMES: DecidedAlone = { id: 'q2-0', question: 'Which column names?', answers: [], options: [], at: 2 };

beforeEach(() => {
  chat.decided = [ORPHANS, NAMES];
  chat.detached = undefined;
  vi.mocked(changeDecision).mockClear();
});
const row = (index: number) => within(screen.getAllByTestId('chat-decided-row')[index]!);

it('lists each question with what was decided, and sends another answer', async () => {
  render(<DecidedWithoutYou />);
  expect(row(0).getByText('Keep them')).toBeInTheDocument();
  expect(row(1).getByText('The agent decided itself')).toBeInTheDocument();

  await userEvent.click(row(0).getByRole('button', { name: 'Change' }));
  await userEvent.click(row(0).getByRole('radio', { name: 'Leave them in the old table' }));
  await userEvent.click(row(0).getByRole('button', { name: 'Send answer' }));
  expect(changeDecision).toHaveBeenLastCalledWith(1, 'c1', 'q1-0', 'Leave them in the old table');

  await userEvent.click(row(1).getByRole('button', { name: 'Change' }));
  await userEvent.type(row(1).getByRole('textbox'), 'Keep the old ones');
  await userEvent.click(row(1).getByRole('button', { name: 'Send answer' }));
  expect(changeDecision).toHaveBeenLastCalledWith(1, 'c1', 'q2-0', 'Keep the old ones');
});

it('draws nothing without decisions, or while an earlier part of the chat is open', () => {
  chat.detached = {};
  const { container, rerender } = render(<DecidedWithoutYou />);
  expect(container).toBeEmptyDOMElement();
  [chat.decided, chat.detached] = [[], undefined];
  rerender(<DecidedWithoutYou />);
  expect(container).toBeEmptyDOMElement();
});
