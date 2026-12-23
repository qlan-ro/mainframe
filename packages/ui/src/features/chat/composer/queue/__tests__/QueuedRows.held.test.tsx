import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { CLAIM_MS, useHeldQueue } from '../held-queue-store';
import {
  focusVisibleComposer,
  mockChat,
  queue,
  ref,
  renderRows,
  rowIds,
  rows,
  sendHeld,
  startEdit,
  toast,
} from './queued-rows-test-harness';

const store = () => useHeldQueue.getState();
const held = () => store().byChat['chat-1'] ?? [];
const hold = (...ids: string[]) => ids.forEach((id, index) => store().hold('chat-1', ref(id, index + 1)));
const buttonsOf = (row: HTMLElement | undefined) => within(row!).queryAllByRole('button');

afterEach(() => vi.useRealTimers());

describe('QueuedRows — held rows after a Stop', () => {
  it('puts held rows first; the first says why and offers to send them all, the rest just wait', () => {
    hold('h1', 'h2');
    mockChat.queued = queue(ref('q1', 3));
    renderRows();

    expect(rowIds()).toEqual(['h1', 'h2', 'q1']);
    expect(rows()[0]).toHaveTextContent('Not sent: the session stopped.');
    expect(rows()[1]).toHaveTextContent('Waitingtext h2');
    expect(within(rows()[1]!).queryByTestId('chat-queued-send-now')).toBeNull();
    expect(within(rows()[2]!).getByText('Queued')).toBeInTheDocument();

    const sendNow = within(rows()[0]!).getByTestId('chat-queued-send-now');
    expect(sendNow).toHaveTextContent('Send both');
    fireEvent.click(sendNow);
    expect(sendHeld).toHaveBeenCalledExactlyOnceWith('h1');
    expect(focusVisibleComposer).toHaveBeenCalledOnce();
  });

  it('counts three or more on the button', () => {
    hold('h1', 'h2', 'h3');
    renderRows();
    expect(screen.getByTestId('chat-queued-send-now')).toHaveTextContent('Send all 3');
  });

  it('never shows a message twice: one in the transcript is forgotten, one in the live queue shows there', () => {
    hold('sent', 'queued', 'held');
    mockChat.transcriptIds = ['sent'];
    mockChat.queued = queue(ref('queued', 2));
    renderRows();

    expect(rowIds()).toEqual(['held', 'queued']);
    expect(rows()[0]).toHaveTextContent('Not sent: the session stopped.');
    expect(within(rows()[1]!).getByText('Queued')).toBeInTheDocument();
    expect(held().map((row) => row.messageId)).toEqual(['queued', 'held']);
  });

  it('edits and removes in the held store; an edit saved while the row is sent fails, so its text is not lost', async () => {
    hold('h1');
    renderRows();
    fireEvent.click(screen.getByTestId('chat-queued-edit'));
    const [edit] = startEdit.mock.calls[0]!;
    expect(edit).toMatchObject({ messageId: 'h1', content: 'text h1' });
    await act(() => edit.save('reworded'));
    expect(held()[0]!.content).toBe('reworded');

    act(() => void store().claimFrom('chat-1', 'h1', 'p1'));
    await expect(edit.save('again')).rejects.toThrow('being sent');
    act(() => store().releasePress('chat-1', 'p1'));

    fireEvent.click(screen.getByTestId('chat-queued-cancel'));
    expect(store().byChat).toEqual({});
  });

  it('shows a row on its way behind what the agent has, with nothing to press until its claim runs out', () => {
    vi.useFakeTimers();
    hold('h1', 'h2');
    store().claimFrom('chat-1', 'h1', 'p1');
    store().startSending('chat-1', 'h1', 'p1', 'key-h1');
    mockChat.queued = queue(ref('b', 9));
    renderRows();

    expect(rowIds()).toEqual(['b', 'h1', 'h2']);
    expect(rows()[1]).toHaveTextContent('Sending…text h1');
    expect(rows()[1]).toHaveAttribute('data-sending');
    expect(within(rows()[1]!).getByRole('status')).toHaveTextContent('Sending…');
    expect(rows()[2]).toHaveTextContent('Waitingtext h2');
    expect([...buttonsOf(rows()[1]), ...buttonsOf(rows()[2])]).toEqual([]);

    act(() => vi.advanceTimersByTime(CLAIM_MS));
    expect(rowIds()).toEqual(['h1', 'h2', 'b']);
    expect(rows()[0]).not.toHaveAttribute('data-sending');
    expect(rows()[0]).toHaveTextContent('It may already have reached the agent.');
    expect(screen.getByTestId('chat-queued-send-now')).toHaveTextContent('Send both again (may duplicate)');
    expect(within(rows()[0]!).getByTestId('chat-queued-cancel')).toBeInTheDocument();
  });

  it('offers no second send while a row behind is on its way', () => {
    hold('h1', 'h2');
    store().claimFrom('chat-1', 'h2', 'p1');
    renderRows();

    expect(rows()[0]).toHaveTextContent('Not sent: the session stopped.');
    expect(screen.queryByTestId('chat-queued-send-now')).toBeNull();
  });

  it('a row the daemon refused says why, offers Send now, and not that it may have arrived', () => {
    hold('h1');
    store().claimFrom('chat-1', 'h1', 'p1');
    store().startSending('chat-1', 'h1', 'p1', 'key-h1');
    store().refuse('chat-1', 'h1', 'p1', 'the session is not running.');
    renderRows();

    expect(rows()[0]).toHaveTextContent('Not sent: the session is not running.');
    expect(rows()[0]).not.toHaveTextContent('may already have reached');
    expect(screen.getByTestId('chat-queued-send-now')).toHaveTextContent('Send now');
  });

  const EXHAUSTED =
    'Mainframe could not open another file or pipe. Stop unused sessions and retry. If the problem persists, restart Mainframe.';
  it.each([
    ['Chat chat-1 not running', 'the session is not running.'],
    [EXHAUSTED, EXHAUSTED],
  ])('a send refused for "%s" says so in the toast too', async (reason, description) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    sendHeld.mockRejectedValueOnce({
      code: -32002,
      message: `session unavailable: ${reason}`,
      data: { '_mainframe.dev': { reason, neverDelivered: true } },
    });
    hold('h1');
    renderRows();

    fireEvent.click(screen.getByTestId('chat-queued-send-now'));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledExactlyOnceWith('Could not send the queued message', { description }),
    );
  });
});
