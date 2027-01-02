import { fireEvent, render, screen } from '@testing-library/react';
import { Alert } from 'react-native';
import { beforeEach, expect, it, vi } from 'vitest';
import { QueueTray, SEND_NOW_DETAIL } from '../QueueTray';

const { sendHeldQueueNow, resumeQueuedMessages, retryQueuedMessage, confirmQueuedMessage } = vi.hoisted(() => ({
  retryQueuedMessage: vi.fn(),
  confirmQueuedMessage: vi.fn(),
  sendHeldQueueNow: vi.fn(),
  resumeQueuedMessages: vi.fn(),
}));
vi.mock('../../../../lib/api', () => ({
  sendHeldQueueNow,
  resumeQueuedMessages,
  retryQueuedMessage,
  confirmQueuedMessage,
}));
vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));

const LONG =
  'Draft the lantern festival schedule, then list every stall that still needs a power outlet near the river path';
const handlers = { onEdit: vi.fn(), onCopy: vi.fn(), onRemove: vi.fn() };

beforeEach(() => {
  sendHeldQueueNow.mockReset().mockResolvedValue(undefined);
  resumeQueuedMessages.mockReset().mockResolvedValue(undefined);
  Object.values(handlers).forEach((fn) => fn.mockReset());
});

function tray(rows: Parameters<typeof QueueTray>[0]['rows']) {
  return render(<QueueTray chatId="chat-1" rows={rows} editingId={null} {...handlers} />);
}

it('shows each queued message with its own actions once open, and folds after one goes to the composer', () => {
  tray([
    { messageId: 'm1', content: LONG, attachmentIds: ['a0'] },
    { messageId: 'm2', content: '', attachmentIds: ['a1', 'a2'] },
  ]);
  expect(screen.getByText(`2 queued · ${LONG}`)).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Edit queued message 1' })).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Show queued messages' }));
  expect(screen.getByText('2 queued')).toBeTruthy();
  for (const text of [LONG, '1 image', '2 images']) expect(screen.getByText(text)).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Remove queued message 1' }));
  expect(handlers.onRemove).toHaveBeenCalledWith(expect.objectContaining({ messageId: 'm1' }));
  expect(screen.getByRole('button', { name: 'Hide queued messages' })).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Copy queued message 2 to composer' }));
  expect(handlers.onCopy).toHaveBeenCalledWith(expect.objectContaining({ messageId: 'm2' }));
  expect(screen.queryByRole('button', { name: 'Edit queued message 1' })).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Show queued messages' }));
  fireEvent.click(screen.getByRole('button', { name: 'Edit queued message 1' }));
  expect(handlers.onEdit).toHaveBeenCalledWith(expect.objectContaining({ messageId: 'm1' }));
  expect(screen.getByRole('button', { name: 'Show queued messages' })).toBeTruthy();
});

it('offers Copy and Remove after context loss with no edit or resume', () => {
  const row = { messageId: 'm1', content: LONG, delivery: 'context-lost' };
  tray([row]);
  expect(screen.getByText('Not sent · ' + LONG)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Show queued messages' }));
  expect(screen.getByText(/worker restarted/)).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Edit queued message 1' })).toBeNull();
  expect(screen.queryByText('Resume')).toBeNull();
  expect(screen.getByRole('button', { name: 'Remove queued message 1' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Copy queued message 1 to composer' }));
  expect(handlers.onCopy).toHaveBeenCalledWith(row);
});

it.each([
  { name: 'no pause', head: {}, action: null },
  { name: 'a pause', head: { pauseReason: 'Stopped' }, action: 'Resume' },
  { name: 'background work', head: { pauseReason: 'Waiting', heldByWork: true }, action: 'Send now' },
])('offers the head action for $name without opening the tray', ({ head, action }) => {
  tray([
    { messageId: 'm1', content: 'Water the ferns', ...head },
    { messageId: 'm2', content: 'Repot the basil', pauseReason: 'Stopped' },
  ]);
  for (const label of ['Resume', 'Send now'])
    expect(screen.queryByRole('button', { name: label }) !== null).toBe(label === action);
  if (!action) return;

  fireEvent.click(screen.getByRole('button', { name: action }));
  if (action === 'Send now') expect(sendHeldQueueNow).toHaveBeenCalledExactlyOnceWith('chat-1', 'm1');
  else expect(resumeQueuedMessages).toHaveBeenCalledExactlyOnceWith('chat-1');

  fireEvent.click(screen.getByRole('button', { name: 'Show queued messages' }));
  expect(screen.getByText(`Paused · ${head.pauseReason}`)).toBeTruthy();
  expect(screen.queryByText(SEND_NOW_DETAIL) !== null).toBe(action === 'Send now');
});

it.each([
  {
    delivery: 'rejected',
    state: 'Not sent',
    reason: 'The message was not sent. The queue is paused.',
    action: 'Send now',
    request: retryQueuedMessage,
    args: ['chat-1', 'm1', 'Water the ferns'],
  },
  {
    delivery: 'unconfirmed',
    state: 'May have been sent',
    reason: 'Not confirmed by the agent. It may have been received.',
    action: 'Mark as sent',
    request: confirmQueuedMessage,
    args: ['chat-1', 'm1'],
  },
])('says why a $delivery message holds the queue, and gets it going again', async (row) => {
  const alert = vi.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  row.request.mockReset().mockRejectedValue(new Error('Offline'));
  tray([
    { messageId: 'm1', content: 'Water the ferns', delivery: row.delivery },
    { messageId: 'm2', content: 'Repot the basil' },
  ]);
  fireEvent.click(screen.getByRole('button', { name: row.action }));
  expect(row.request).toHaveBeenCalledExactlyOnceWith(...row.args);
  await vi.waitFor(() => expect(alert).toHaveBeenCalledOnce());
  expect(screen.getByText(`${row.state} · Water the ferns`)).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Show queued messages' }));
  expect(screen.getByRole('button', { name: `Queued message 1, ${row.state}, Water the ferns` })).toBeTruthy();
  expect(screen.getByText(row.reason)).toBeTruthy();
  expect(screen.getAllByText('Waiting on the message above')).toHaveLength(1);
  alert.mockRestore();
});

const HELD = [
  { messageId: 'h1', content: 'Water the ferns' },
  { messageId: 'h2', content: 'Prune the roses', unconfirmed: true },
];

it.each([
  { chat: 'a writable chat', onEdit: vi.fn(), action: true },
  { chat: 'a read-only chat', onEdit: undefined, action: false },
])('names a refused message apart from the held ones in $chat', ({ onEdit, action }) => {
  const refused = [{ messageId: 'm1', content: 'Water the ferns', delivery: 'rejected' as const }];
  render(
    <QueueTray
      chatId="chat-1"
      rows={refused}
      heldRows={HELD}
      editingId={null}
      onEdit={onEdit}
      onCopy={vi.fn()}
      onRemove={vi.fn()}
    />,
  );
  expect(screen.getByTestId('chat-queue-line')).toHaveTextContent(action ? 'Not sentSend now' : 'Not sent');
  expect(screen.queryByTestId('queue-send-now') !== null).toBe(action);
});

it('says how to send a refused picture again, which the worker does not take as an edit', () => {
  tray([{ messageId: 'm1', content: '', attachmentIds: ['a'], delivery: 'rejected' }]);
  expect(screen.queryByRole('button', { name: 'Send now' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Show queued messages' }));
  expect(screen.getByText('Copy it to the message box, then remove this one.')).toBeTruthy();
});

it('does not tell a reader to remove a refused picture, which Copy would not keep there', () => {
  const refused = [{ messageId: 'm1', content: '', attachmentIds: ['a'], delivery: 'rejected' as const }];
  render(<QueueTray chatId="chat-1" rows={refused} editingId={null} onCopy={vi.fn()} onRemove={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Show queued messages' }));
  expect(screen.getByText('The message was not sent. The queue is paused.')).toBeTruthy();
  expect(screen.queryByText(/then remove this one/)).toBeNull();
});

function heldTray(heldRows: typeof HELD, rows: Parameters<typeof QueueTray>[0]['rows'] = []) {
  const onSendHeld = vi.fn();
  const tray = (held: typeof HELD) => (
    <QueueTray chatId="chat-1" rows={rows} heldRows={held} editingId={null} {...handlers} onSendHeld={onSendHeld} />
  );
  const view = render(tray(heldRows));
  return Object.assign(onSendHeld, { rerender: (held: typeof HELD) => view.rerender(tray(held)) });
}

it.each([
  { name: 'cancel sends nothing', choice: 'Cancel', sent: 0 },
  { name: 'resend sends the whole batch from its head', choice: 'Send all 2', sent: 1 },
])('asks before resending a held batch with an uncertain row behind a sure one: $name', ({ choice, sent }) => {
  const alert = vi.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  const onSendHeld = heldTray(HELD, [{ messageId: 'm1', content: 'Repot the basil', pauseReason: 'Stopped' }]);
  expect(screen.getByText('1 not sent, 1 may have been sent · Water the ferns')).toBeTruthy();
  expect(screen.getByText('Queued · Paused')).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Send all 2 held messages, 1 may have been sent' }));
  expect(onSendHeld).not.toHaveBeenCalled();
  const [title, body, buttons = []] = alert.mock.calls[0] ?? [];
  expect(title).toBe('Send all 2 held messages again?');
  expect(body).toContain('1 of them may already have reached the agent');
  expect(buttons.map((button) => button.text)).toEqual(['Cancel', 'Send all 2']);
  buttons.find((button) => button.text === choice)?.onPress?.();
  expect(onSendHeld).toHaveBeenCalledTimes(sent);
  if (sent) expect(onSendHeld).toHaveBeenCalledWith(HELD);

  fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
  expect(resumeQueuedMessages).toHaveBeenCalledExactlyOnceWith('chat-1');
  expect(onSendHeld).toHaveBeenCalledTimes(sent);
  alert.mockRestore();
});

it('sends a held batch that certainly did not go out at once, naming its count', () => {
  const alert = vi.spyOn(Alert, 'alert');
  const onSendHeld = heldTray(
    [HELD[0]!, { messageId: 'h2', content: 'Prune the roses' }],
    [
      { messageId: 'm1', content: 'Repot the basil', pauseReason: 'Waiting', heldByWork: true },
      { messageId: 'm2', content: 'Feed the tomatoes' },
    ],
  );
  expect(screen.getByText('2 not sent · Water the ferns')).toBeTruthy();
  expect(screen.getByText('2 queued · Paused')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Send all 2 held messages' }));
  expect(alert).not.toHaveBeenCalled();
  expect(onSendHeld).toHaveBeenCalledExactlyOnceWith([HELD[0], { messageId: 'h2', content: 'Prune the roses' }]);

  fireEvent.click(screen.getByRole('button', { name: 'Send now' }));
  expect(sendHeldQueueNow).toHaveBeenCalledExactlyOnceWith('chat-1', 'm1');
});

it('asks before resending a single message that may have been sent, and keeps rows in order when open', () => {
  const alert = vi.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  const onSendHeld = heldTray([HELD[1]!], [{ messageId: 'm1', content: 'Repot the basil' }]);
  expect(screen.getByText('May have been sent · Prune the roses')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Send the held message again' }));
  expect(alert.mock.calls[0]?.[0]).toBe('Send this message again?');
  expect(onSendHeld).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: 'Show queued messages' }));
  expect(screen.getByRole('button', { name: 'Queued message 1, May have been sent, Prune the roses' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Edit queued message 1' }));
  expect(handlers.onEdit).toHaveBeenCalledWith(expect.objectContaining({ messageId: 'h2', held: true }));
  alert.mockRestore();
});

it('sends the rows the confirmation named, even when the held rows change while it is open', () => {
  const alert = vi.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  const onSendHeld = heldTray(HELD);
  fireEvent.click(screen.getByRole('button', { name: 'Send all 2 held messages, 1 may have been sent' }));
  onSendHeld.rerender([...HELD, { messageId: 'h3', content: 'Stopped image', unconfirmed: true }]);

  alert.mock.calls[0]?.[2]?.find((button) => button.text === 'Send all 2')?.onPress?.();

  expect(onSendHeld).toHaveBeenCalledExactlyOnceWith(HELD);
  alert.mockRestore();
});

it('removes one message on a double tap, and the next one on a later tap', () => {
  vi.useFakeTimers();
  const second = { messageId: 'm2', content: 'Repot the basil' };
  const show = (rows: Parameters<typeof QueueTray>[0]['rows']) => (
    <QueueTray chatId="chat-1" rows={rows} editingId={null} {...handlers} />
  );
  const { rerender } = render(show([{ messageId: 'm1', content: 'Water the ferns' }, second]));
  fireEvent.click(screen.getByRole('button', { name: 'Show queued messages' }));
  const remove = () => fireEvent.click(screen.getByRole('button', { name: 'Remove queued message 1' }));
  const removed = () => handlers.onRemove.mock.calls.map(([row]) => row.messageId);
  remove();
  rerender(show([second]));
  vi.advanceTimersByTime(330);
  remove();
  expect(removed()).toEqual(['m1']);
  vi.advanceTimersByTime(600);
  remove();
  expect(removed()).toEqual(['m1', 'm2']);
  vi.useRealTimers();
});
