import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { QueueTray, SEND_NOW_DETAIL } from '../QueueTray';

const { sendHeldQueueNow, resumeQueuedMessages } = vi.hoisted(() => ({
  sendHeldQueueNow: vi.fn(),
  resumeQueuedMessages: vi.fn(),
}));
vi.mock('../../../../lib/api', () => ({ sendHeldQueueNow, resumeQueuedMessages }));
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

it('folds the queue to one line and opens it to the full text of every message with its actions', () => {
  tray([
    { messageId: 'm1', content: LONG },
    { messageId: 'm2', content: '', attachmentIds: ['a1', 'a2'] },
  ]);
  expect(screen.getByText(`2 queued · ${LONG}`)).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Edit queued message 1' })).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Show queued messages' }));
  expect(screen.getByText(LONG)).toBeTruthy();
  expect(screen.getByText('2 images')).toBeTruthy();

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

it('puts what a Stop gave back ahead of a paused queue and keeps both head actions on the folded line', () => {
  const onSendHeld = vi.fn();
  render(
    <QueueTray
      chatId="chat-1"
      rows={[{ messageId: 'm1', content: 'Repot the basil', pauseReason: 'Stopped' }]}
      heldRows={[{ messageId: 'h1', content: 'Water the ferns', unconfirmed: true }]}
      editingId={null}
      {...handlers}
      onSendHeld={onSendHeld}
    />,
  );
  expect(screen.getByText('May have been sent +1 · Water the ferns')).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Send the held messages again' }));
  fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
  expect(onSendHeld).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ messageId: 'h1' }));
  expect(resumeQueuedMessages).toHaveBeenCalledExactlyOnceWith('chat-1');

  fireEvent.click(screen.getByRole('button', { name: 'Show queued messages' }));
  expect(screen.getByText('May have been sent')).toBeTruthy();
  expect(screen.getByText('Paused · Stopped')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Edit queued message 1' }));
  expect(handlers.onEdit).toHaveBeenCalledWith(expect.objectContaining({ messageId: 'h1', held: true }));
});
