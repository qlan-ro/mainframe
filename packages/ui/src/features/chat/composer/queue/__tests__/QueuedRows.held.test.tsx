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
  toast,
} from './queued-rows-test-harness';

const store = () => useHeldQueue.getState();
const held = () => store().byChat['chat-1'] ?? [];
const buttonsOf = (row: HTMLElement | undefined) => within(row!).queryAllByRole('button');

afterEach(() => vi.useRealTimers());

/** Rows whose send was refused: they stay, each with its own actions. */
const refuse = (...ids: string[]) =>
  ids.forEach((id, index) => store().hold('chat-1', ref(id, index + 1), { refused: 'the session is not running.' }));

describe('QueuedRows — messages that failed or are on their way', () => {
  it('puts failed messages first, each sent or removed on its own', () => {
    refuse('h1', 'h2');
    mockChat.queued = queue(ref('q1', 3));
    renderRows();

    expect(rowIds()).toEqual(['h1', 'h2', 'q1']);
    expect(rows()[1]).toHaveTextContent('Not sent: the session is not running.');
    fireEvent.click(within(rows()[1]!).getByTestId('chat-queued-send-now'));
    expect(sendHeld).toHaveBeenCalledExactlyOnceWith('h2');
    expect(focusVisibleComposer).toHaveBeenCalledOnce();
    fireEvent.click(within(rows()[0]!).getByTestId('chat-queued-cancel'));
    expect(rowIds()).toEqual(['h2', 'q1']);
  });

  it('never shows a message twice: one in the transcript is forgotten, one in the live queue shows there', () => {
    refuse('sent', 'queued', 'held');
    mockChat.transcriptIds = ['sent'];
    mockChat.queued = queue(ref('queued', 2));
    renderRows();

    expect(rowIds()).toEqual(['held', 'queued']);
    expect(held().map((row) => row.messageId)).toEqual(['queued', 'held']);
  });

  it('shows a row on its way behind what the agent has, with nothing to press until its claim runs out', () => {
    vi.useFakeTimers();
    refuse('h1');
    store().claimOne('chat-1', 'h1', 'p1');
    store().startSending('chat-1', 'h1', 'p1', 'key-h1');
    mockChat.queued = queue(ref('b', 9));
    renderRows();

    expect(rowIds()).toEqual(['b', 'h1']);
    expect(rows()[1]).toHaveTextContent('Sending…text h1');
    expect(rows()[1]).toHaveAttribute('data-sending');
    expect(within(rows()[1]!).getByRole('status')).toHaveTextContent('Sending…');
    expect(buttonsOf(rows()[1])).toEqual([]);

    act(() => vi.advanceTimersByTime(CLAIM_MS));
    expect(rowIds()).toEqual(['h1', 'b']);
    expect(rows()[0]).not.toHaveAttribute('data-sending');
    expect(rows()[0]).toHaveTextContent('It may already have reached the agent.');
    expect(screen.getByTestId('chat-queued-send-now')).toHaveTextContent('Send again (may duplicate)');
    expect(within(rows()[0]!).getByTestId('chat-queued-cancel')).toBeInTheDocument();
  });

  it('offers no second send while a row behind is on its way', () => {
    refuse('h1', 'h2');
    store().claimOne('chat-1', 'h2', 'p1');
    renderRows();

    expect(screen.queryByTestId('chat-queued-send-now')).toBeNull();
  });

  it('a row the daemon refused says why, offers Send now, and not that it may have arrived', () => {
    refuse('h1');
    store().claimOne('chat-1', 'h1', 'p1');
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
    refuse('h1');
    renderRows();

    fireEvent.click(screen.getByTestId('chat-queued-send-now'));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledExactlyOnceWith('Could not send the queued message', { description }),
    );
  });
});
