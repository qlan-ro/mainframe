import { describe, expect, it } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import {
  cancelQueued,
  confirmQueuedMessage,
  editQueued,
  mockChat,
  queue,
  ref,
  renderRows,
  resumeQueue,
  rowIds,
  rows,
  sendQueueNow,
} from './queued-rows-test-harness';

describe('QueuedRows — queued rows', () => {
  it('lists queued messages oldest first with their files, and not a steered one: it is in the transcript', () => {
    const steered = ref('m3', 3, { steered: true });
    mockChat.queued = queue(
      steered,
      ref('m2', 2, { attachmentIds: ['a', 'b'] }),
      ref('m1', 1, { attachmentIds: ['a'] }),
    );
    const { container, update } = renderRows();

    expect(screen.getByRole('list', { name: 'Queued messages' })).toBeInTheDocument();
    expect(rowIds()).toEqual(['m1', 'm2']);
    expect(rows()[0]).toHaveTextContent(/^1text m11 file$/);
    expect(rows()[1]).toHaveTextContent(/^2text m22 files$/);

    mockChat.queued = queue(steered);
    update();
    expect(container).toBeEmptyDOMElement();
  });

  it('calls a single waiting message Queued, and removes it through the daemon', () => {
    mockChat.queued = queue(ref('m1', 1));
    renderRows();
    expect(rows()[0]).toHaveTextContent(/^Queuedtext m1$/);
    fireEvent.click(screen.getByTestId('chat-queued-cancel'));
    expect(cancelQueued).toHaveBeenCalledExactlyOnceWith('m1');
  });

  it('removes one message on a double click, not the one that takes its place', () => {
    const next = ref('m2', 2);
    mockChat.queued = queue(ref('m1', 1), next);
    const { update } = renderRows();
    fireEvent.click(within(rows()[0]!).getByTestId('chat-queued-cancel'), { detail: 1 });
    mockChat.queued = queue(next);
    update();
    const remove = screen.getByTestId('chat-queued-cancel');
    fireEvent.click(remove, { detail: 2 });
    expect(cancelQueued).toHaveBeenCalledExactlyOnceWith('m1');

    fireEvent.click(remove, { detail: 1 });
    expect(cancelQueued).toHaveBeenLastCalledWith('m2');
  });

  it('shows the pause reason and one Resume action alongside edit and remove', () => {
    mockChat.queued = queue(ref('m1', 1, { pauseReason: 'Stopped' }), ref('m2', 2, { pauseReason: 'Stopped' }));
    renderRows();

    expect(screen.getAllByText('Paused · Stopped')).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: 'Edit queued message' })).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: 'Remove queued message' })).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
    expect(resumeQueue).toHaveBeenCalledOnce();
  });

  it('says Paused after a limit only while the session waits for the person', () => {
    const limit = { by: 'limit' as const, resetsAt: Date.now() + 60_000 };
    mockChat.queued = queue(ref('m1', 1, { pauseReason: 'Limit reached' }));
    mockChat.stoppedBy = { ...limit, waitsForYou: false };
    const { update } = renderRows();
    expect(rows()[0]).toHaveTextContent(/^Queuedtext m1$/);

    mockChat.stoppedBy = { ...limit, waitsForYou: true };
    update();
    expect(rows()[0]).toHaveTextContent('Paused · Limit reached');
    expect(screen.getByRole('button', { name: 'Resume' })).toBeInTheDocument();
  });

  it('offers Send now, with its risk, on a queue held by background work', () => {
    const held = { pauseReason: 'Waiting for background agents', heldByWork: true };
    mockChat.queued = queue(ref('m1', 1, held), ref('m2', 2, held));
    renderRows();

    expect(screen.getAllByText('Paused · Waiting for background agents')).toHaveLength(2);
    expect(rows()[0]).toHaveTextContent('Send now may add it to the work still running.');
    expect(rows()[1]).not.toHaveTextContent('Send now may add');
    expect(screen.queryByRole('button', { name: 'Resume' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Send now' }));
    expect(sendQueueNow).toHaveBeenCalledExactlyOnceWith('m1');
    expect(resumeQueue).not.toHaveBeenCalled();
  });

  it('shows a rejected message as failed, to send again, edit or remove', () => {
    mockChat.queued = queue(ref('m1', 1, { delivery: 'rejected', pauseReason: 'Stopped' }));
    renderRows();

    expect(rows()[0]).toHaveTextContent('The message was not sent. The queue is paused.');
    expect(rows()[0]).not.toHaveTextContent('Waiting on the message above');
    expect(screen.getByTestId('chat-queued-edit')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Resume' })).toBeNull();
    fireEvent.click(screen.getByTestId('chat-queued-retry'));
    expect(editQueued).toHaveBeenCalledExactlyOnceWith('m1', 'text m1');
  });

  it('says why a message cannot simply be sent again after the worker restarted', () => {
    mockChat.queued = queue(ref('m1', 1, { delivery: 'context-lost', pauseReason: 'Stopped' }));
    renderRows();
    expect(rows()[0]).toHaveTextContent('Not sent: the worker restarted and lost its private instructions.');
    for (const name of ['Send now', 'Resume', 'Mark as sent']) {
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
    expect(screen.getByRole('button', { name: 'Edit queued message' })).toBeInTheDocument();
  });

  it('holds the queue behind an uncertain message until the user settles it', () => {
    const next = ref('m2', 2, { pauseReason: 'Session ended' });
    mockChat.queued = queue(ref('m1', 1, { delivery: 'unconfirmed', pauseReason: 'Session ended' }), next);
    const { update } = renderRows();

    expect(rows()[0]).toHaveTextContent(/^Uncertain.*Not confirmed by the agent\. It may have been received\./);
    expect(rows()[1]).toHaveTextContent('Waiting on the message above');
    expect(screen.queryByRole('button', { name: 'Resume' })).toBeNull();
    fireEvent.click(within(rows()[0]!).getByRole('button', { name: 'Mark as sent' }));
    expect(confirmQueuedMessage).toHaveBeenCalledExactlyOnceWith(4200, 'chat-1', 'm1');

    mockChat.queued = queue(next);
    update();
    expect(screen.getByRole('button', { name: 'Resume' })).toBeInTheDocument();
  });
});
