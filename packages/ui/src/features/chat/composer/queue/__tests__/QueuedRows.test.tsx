import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import {
  cancelQueued,
  composer,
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
  startEdit,
  toast,
} from './queued-rows-test-harness';

/** The text goes behind the draft, and the files with it; `description` names those that did not go. */
async function expectCopied(text: string, files: string[], message: string, description?: string) {
  expect(composer.setText).toHaveBeenLastCalledWith(`draft\n\n${text}`);
  await waitFor(() => expect(toast.info).toHaveBeenCalledExactlyOnceWith(message, { description }));
  expect(composer.addAttachment.mock.calls.map(([file]) => (file as File).name)).toEqual(files);
}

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
    expect(rows()[0]).toHaveTextContent(/^Queuedtext m1 · 1 file$/);
    expect(rows()[1]).toHaveTextContent(/^Queuedtext m2 · 2 files$/);

    mockChat.queued = queue(steered);
    update();
    expect(container).toBeEmptyDOMElement();
  });

  it('removes through the daemon, and edits in the composer, where an edit that came too late stays', async () => {
    mockChat.queued = queue(ref('m1', 1, { attachmentIds: ['a'] }));
    renderRows();
    fireEvent.click(screen.getByTestId('chat-queued-cancel'));
    expect(cancelQueued).toHaveBeenCalledExactlyOnceWith('m1');

    fireEvent.click(screen.getByTestId('chat-queued-edit'));
    expect(startEdit).toHaveBeenCalledExactlyOnceWith({
      messageId: 'm1',
      content: 'text m1',
      recover: expect.any(Function),
    });
    await startEdit.mock.calls[0]![0].recover('replacement');
    await expectCopied('replacement', ['a.txt'], 'This message was already sent. Your edit is still in the composer.');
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

  it('shows a rejected message as failed with Retry, and no edit', () => {
    mockChat.queued = queue(ref('m1', 1, { delivery: 'rejected', pauseReason: 'Stopped' }));
    renderRows();

    expect(rows()[0]).toHaveTextContent('The message was not sent. The queue is paused.');
    expect(rows()[0]).not.toHaveTextContent('Waiting on the message above');
    expect(screen.queryByTestId('chat-queued-edit')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Resume' })).toBeNull();
    fireEvent.click(screen.getByTestId('chat-queued-retry'));
    expect(editQueued).toHaveBeenCalledExactlyOnceWith('m1', 'text m1');
  });

  it('recovers a prompt after restart without retrying it or dropping the original', async () => {
    mockChat.queued = queue(ref('m1', 1, { delivery: 'context-lost', pauseReason: 'Stopped' }));
    renderRows();
    expect(rows()[0]).toHaveTextContent('The worker restarted and lost the private instructions.');
    for (const name of ['Retry', 'Resume', 'Mark as sent', 'Edit queued message']) {
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
    fireEvent.click(screen.getByRole('button', { name: 'Copy to composer' }));
    await expectCopied('text m1', [], 'Copied to the composer. Remove the queued original before sending the copy.');
    expect(cancelQueued).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Remove queued message' }));
    expect(cancelQueued).toHaveBeenCalledExactlyOnceWith('m1');
  });

  it('shows recovery actions in place of Resume while the head is uncertain', async () => {
    composer.addAttachment.mockRejectedValueOnce(new Error('Cannot read file'));
    const next = ref('m2', 2, { pauseReason: 'Session ended' });
    mockChat.queued = queue(
      ref('m1', 1, { delivery: 'unconfirmed', pauseReason: 'Session ended', attachmentIds: ['bad', 'good'] }),
      next,
    );
    const { update } = renderRows();

    expect(rows()[0]).toHaveTextContent(/^Uncertain.*Not confirmed by the agent\. It may have been received\./);
    expect(rows()[1]).toHaveTextContent('Waiting on the message above');
    expect(screen.queryByRole('button', { name: 'Resume' })).toBeNull();
    const head = within(rows()[0]!);
    expect(head.queryByTestId('chat-queued-edit')).toBeNull();

    // A copy leaves the message where it is, for the user to settle.
    fireEvent.click(head.getByRole('button', { name: 'Copy to composer' }));
    await expectCopied(
      'text m1',
      ['bad.txt', 'good.txt'],
      'Copied to the composer. Mark the queued message as sent or remove it, then send the copy.',
      'Could not copy: bad.txt',
    );
    expect(cancelQueued).not.toHaveBeenCalled();
    expect(confirmQueuedMessage).not.toHaveBeenCalled();

    fireEvent.click(head.getByRole('button', { name: 'Mark as sent' }));
    expect(confirmQueuedMessage).toHaveBeenCalledExactlyOnceWith(4200, 'chat-1', 'm1');
    fireEvent.click(head.getByRole('button', { name: 'Remove queued message' }));
    expect(cancelQueued).toHaveBeenCalledExactlyOnceWith('m1');

    mockChat.queued = queue(next);
    update();
    expect(screen.getByRole('button', { name: 'Resume' })).toBeInTheDocument();
  });
});
