import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useFindInChatStore } from '@/features/chat/find/find-in-chat-store';
import { ForkHistory } from '@/features/chat/thread/ForkHistory';

const row = (text: string, role: string, time: number) => ({ text, role, createdAt: new Date(time) });
const copied = [row('original question', 'user', 10), row('original answer', 'assistant', 20)];
let rows = [...copied];
vi.mock('@/features/chat/view-model/message-data', () => ({
  useThreadMessagesSelector: (select: (messages: typeof rows) => number) => select(rows),
}));
function history() {
  return (
    <ForkHistory createdAt={30}>{(offset) => rows.slice(offset).map((m) => <p key={m.text}>{m.text}</p>)}</ForkHistory>
  );
}

it('keeps the original visible until the first new prompt, then reveals it on demand and during search', () => {
  rows = [...copied];
  const view = render(history());
  expect(screen.getByText('original answer')).toBeVisible();
  rows.push(row('new question', 'user', 40));
  view.rerender(history());
  expect(screen.getByText('new question')).toBeVisible();
  expect(screen.queryByText('original answer')).toBeNull();
  const toggle = screen.getByRole('button', { name: '2 messages from before the fork' });
  fireEvent.click(toggle);
  expect(screen.getByText('original answer')).toBeVisible();
  fireEvent.click(toggle);
  expect(screen.queryByText('original answer')).toBeNull();
  act(() => useFindInChatStore.getState().open());
  expect(screen.getByText('original question')).toBeVisible();
  act(() => useFindInChatStore.getState().close());
  expect(screen.queryByText('original question')).toBeNull();
});

it('leaves mixed or missing dates visible when the fork boundary is ambiguous', () => {
  rows = [...copied, row('new question', 'user', 40), row('older answer', 'assistant', 15)];
  const view = render(history());
  expect(screen.getByText('original question')).toBeVisible();
  rows = [...copied, row('undated', 'user', NaN)];
  view.rerender(history());
  expect(screen.getByText('original question')).toBeVisible();
});
