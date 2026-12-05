import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DisplayMessage } from '@qlan-ro/mainframe-types';
import type { QueueCancelOutcome } from '../api';

const cancelQueuedMessage = vi.fn<(chatId: string, messageId: string) => Promise<QueueCancelOutcome>>();
vi.mock('../api', () => ({ cancelQueuedMessage: (c: string, m: string) => cancelQueuedMessage(c, m) }));

import { cancelQueuedSend, removeQueuedSend } from '../queued-messages';
import { mergePendingSends, userMessageIds } from '../pending-sends';
import { useChatsStore } from '../../store/chats';
import { usePendingSendsStore } from '../../store/pending-sends';

function user(id: string, text: string, queued = false, delivery?: string): DisplayMessage {
  return {
    id,
    chatId: 'c1',
    type: 'user',
    content: [{ type: 'text', text }],
    timestamp: '2026-01-01T00:00:00.000Z',
    ...(queued ? { metadata: { queued: true, ...(delivery ? { queueDelivery: delivery } : {}) } } : {}),
  };
}

function sendOptimistically(id: string, text: string): void {
  usePendingSendsStore.getState().add('c1', {
    id,
    text,
    images: [],
    timestamp: '2026-01-01T00:00:05.000Z',
    baselineIds: userMessageIds(useChatsStore.getState().messages.get('c1') ?? []),
  });
}

/** What the transcript shows for chat c1 right now, optimistic bubbles included. */
function screenTexts(): string[] {
  const messages = useChatsStore.getState().messages.get('c1') ?? [];
  const pending = usePendingSendsStore.getState().byChat.get('c1') ?? [];
  return mergePendingSends('c1', messages, pending).messages.map((m) =>
    m.content.map((c) => (c.type === 'text' ? c.text : '')).join(''),
  );
}

beforeEach(() => {
  cancelQueuedMessage.mockReset().mockResolvedValue('cancelled');
  useChatsStore.setState({ messages: new Map() });
  usePendingSendsStore.setState({ byChat: new Map() });
});

describe('cancelling a queued message', () => {
  it('leaves no sent bubble behind once the daemon drops the queued echo', async () => {
    useChatsStore.getState().setMessages('c1', [user('u1', 'first')]);
    sendOptimistically('p1', 'cancel me please');
    // The daemon queues the send behind the running turn.
    useChatsStore.getState().setMessages('c1', [user('u1', 'first'), user('q1', 'cancel me please', true)]);
    expect(screenTexts()).toEqual(['first', 'cancel me please']);

    await cancelQueuedSend('c1', 'q1');
    // ... and the daemon's queue_state no longer lists it.
    useChatsStore.getState().setMessages('c1', [user('u1', 'first')]);

    expect(cancelQueuedMessage).toHaveBeenCalledWith('c1', 'q1');
    expect(screenTexts()).toEqual(['first']);
  });

  it('removes only the pending send of the cancelled message when two share a text', async () => {
    useChatsStore.getState().setMessages('c1', []);
    sendOptimistically('p1', 'again');
    sendOptimistically('p2', 'again');
    useChatsStore.getState().setMessages('c1', [user('q1', 'again', true), user('q2', 'again', true)]);

    await cancelQueuedSend('c1', 'q2');
    useChatsStore.getState().setMessages('c1', [user('q1', 'again', true)]);

    expect(screenTexts()).toEqual(['again']);
  });

  it('still asks the daemon to cancel a message that has no pending send (sent from another client)', async () => {
    useChatsStore.getState().setMessages('c1', [user('q1', 'from the desktop', true)]);

    await cancelQueuedSend('c1', 'q1');

    expect(cancelQueuedMessage).toHaveBeenCalledWith('c1', 'q1');
    expect(usePendingSendsStore.getState().byChat.size).toBe(0);
  });
});

describe('editing a queued message', () => {
  it('shows exactly one bubble, with the new text, after the edit is resent', async () => {
    useChatsStore.getState().setMessages('c1', [user('u1', 'first')]);
    sendOptimistically('p1', 'After that write a 300 word story about a lighthouse keeper');
    useChatsStore
      .getState()
      .setMessages('c1', [
        user('u1', 'first'),
        user('q1', 'After that write a 300 word story about a lighthouse keeper', true),
      ]);

    // Edit + resend: the old queued message is cancelled, then the new text is sent.
    await cancelQueuedSend('c1', 'q1');
    sendOptimistically('p2', 'After that write a haiku');
    useChatsStore.getState().setMessages('c1', [user('u1', 'first'), user('q2', 'After that write a haiku', true)]);

    expect(screenTexts()).toEqual(['first', 'After that write a haiku']);
  });
});

describe('removing a queued message that already left', () => {
  it('shows nothing when the daemon takes it back', async () => {
    useChatsStore.getState().setMessages('c1', [user('q1', 'queued', true)]);
    await expect(removeQueuedSend('c1', 'q1')).resolves.toBeNull();
  });

  it('says the message was already sent only when the daemon says so', async () => {
    cancelQueuedMessage.mockResolvedValue('sent');
    useChatsStore.getState().setMessages('c1', [user('q1', 'queued', true)]);
    const notice = await removeQueuedSend('c1', 'q1');
    expect(notice?.title).toBe('This message was already sent');
  });

  it('says the message is no longer queued, not that it was sent, when the daemon has no such row', async () => {
    cancelQueuedMessage.mockResolvedValue('not_found');
    useChatsStore.getState().setMessages('c1', [user('q1', 'queued', true)]);
    const notice = await removeQueuedSend('c1', 'q1');
    expect(notice?.title).toBe('This message is no longer in the queue');
  });

  it('says delivery is uncertain when the daemon cannot tell, whatever the local row shows', async () => {
    cancelQueuedMessage.mockResolvedValue('unknown');
    useChatsStore.getState().setMessages('c1', []);
    const notice = await removeQueuedSend('c1', 'q1');
    expect(notice?.title).toBe('This message may already have been sent');
  });

  it('does not call an unconfirmed row sent when the daemon only says it is gone', async () => {
    cancelQueuedMessage.mockResolvedValue('not_found');
    useChatsStore.getState().setMessages('c1', [user('q1', 'queued', true, 'unconfirmed')]);
    const notice = await removeQueuedSend('c1', 'q1');
    expect(notice?.title).toBe('This message is no longer in the queue');
  });
});
