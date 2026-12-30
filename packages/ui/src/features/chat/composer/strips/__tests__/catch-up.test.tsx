import { fireEvent, screen } from '@testing-library/react';
import type { Chat } from '@qlan-ro/mainframe-types';
import { beforeEach, expect, it, vi } from 'vitest';
import { renderStrip, rowIds, setGates } from './activity-strip-test-harness';

const { catchUp, open } = vi.hoisted(() => ({ catchUp: vi.fn(), open: { chat: {} as Partial<Chat> } }));
vi.mock('@/lib/api/chats', () => ({ catchUp }));
vi.mock('../../../runtime/chat-extras', () => ({
  useChatExtrasSelector: (select: (extras: object) => unknown) => select({ port: 1, state: { chatConfig: open.chat } }),
}));

const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
const row = () => screen.getByTestId('composer-catch-up');
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
let id = 0;
beforeEach(() => {
  open.chat = { id: `chat-${id++}`, updatedAt: ago(0), lastWrittenAt: ago(22) };
});

it('asks once on a press, keeps the points through Hide and a switch of sessions, and drops them once the person writes', async () => {
  catchUp.mockResolvedValue({ done: 'Refunds in the web statement', decided: 'A refund counts on its day' });
  const { unmount } = renderStrip();
  expect(row()).toHaveTextContent('Last used 3 weeks agoCatch me up');
  expect(catchUp).not.toHaveBeenCalled();

  press('Catch me up');
  expect(row()).toHaveTextContent('Reading the whole session…');
  const points = await screen.findByTestId('composer-catch-up-points');
  expect(points).toHaveTextContent('DoneRefunds in the web statementDecidedA refund counts on its day');
  expect(points).not.toHaveTextContent('Open');

  press('Hide');
  expect(row()).toHaveTextContent('Last used 3 weeks ago');
  expect(screen.queryByTestId('composer-catch-up-points')).toBeNull();
  press('Catch me up');
  unmount();
  const again = renderStrip();
  expect(screen.getByTestId('composer-catch-up-points')).toBeVisible();
  expect(catchUp).toHaveBeenCalledExactlyOnceWith(1, open.chat.id);

  open.chat = { ...open.chat, lastWrittenAt: ago(0) };
  again.unmount();
  renderStrip();
  expect(screen.queryByTestId('composer-activity-strip')).toBeNull();
});

it.each([
  ['nothing was written', () => catchUp.mockResolvedValueOnce(null)],
  ['the worker refuses', () => catchUp.mockRejectedValueOnce(new Error('offline'))],
])('offers another try when %s', async (_, fail) => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  fail();
  renderStrip();
  press('Catch me up');
  expect(await screen.findByText('Couldn’t catch you up')).toBeVisible();
  catchUp.mockResolvedValueOnce({ open: 'The PDF' });
  press('Try again');
  expect(await screen.findByText('The PDF')).toBeVisible();
});

it('gives way to a request above the message box', () => {
  setGates({ entry: { requestId: 'r' }, from: null });
  renderStrip();
  expect(screen.queryByTestId('composer-activity-strip')).toBeNull();
  setGates(undefined);
  renderStrip();
  expect(rowIds()).toEqual(['composer-catch-up']);
});
