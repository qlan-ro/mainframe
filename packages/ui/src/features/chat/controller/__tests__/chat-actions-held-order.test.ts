// @vitest-environment jsdom
/** Held rows keep their order however often they are sent, queued by the agent, and stopped again. */
import { beforeEach, expect, it, vi } from 'vitest';
import { NotSentError } from '@qlan-ro/mainframe-client-core';
import type { QueuedMessageRef } from '@qlan-ro/mainframe-types';

vi.mock('../../../../lib/api/chats', () => ({ cancelQueuedMessage: vi.fn().mockResolvedValue('cancelled') }));

import { useHeldQueue } from '../../composer/queue/held-queue-store';
import { forgetSent } from '../../composer/queue/sent-order';
import { holdQueuedMessages, sendHeldMessages } from '../chat-actions';
import { CHAT, makeHost, ref } from './chat-action-kit';

const hold = (id: string, second: number, content: string, attachmentIds?: string[]) =>
  useHeldQueue.getState().hold(CHAT, ref(id, second, { content, attachmentIds }));
const heldTexts = () => useHeldQueue.getState().byChat[CHAT]!.map((row) => row.content);
const LOST = new NotSentError('connection closed');

beforeEach(() => {
  localStorage.clear();
  useHeldQueue.setState({ byChat: {} });
  forgetSent(CHAT);
});

/** A busy agent: what it queues gets a new id and a new, later time. */
function queueingDaemon() {
  const rig = makeHost({ running: true });
  const queue: QueuedMessageRef[] = [];
  const enqueue = (content: string, attachmentIds?: string[]) => {
    const queuedMessageId = `q${queue.length + 1}`;
    const timestamp = `2026-11-24T11:00:0${queue.length}.000Z`;
    queue.push(ref(queuedMessageId, 0, { content, attachmentIds, timestamp }));
    rig.host.dispatch({ type: 'queued.snapshot', refs: [...queue] });
    return { queued: true, queuedMessageId };
  };
  rig.sendPrompt.mockImplementation(async (content, meta) => enqueue(content, meta.attachmentIds));
  return { ...rig, enqueue };
}

it.each(['before', 'after'])(
  'puts a row the agent queued ahead of those that never went out, and one typed since last (shown %s the answer)',
  async (shown) => {
    hold('a', 1, 'A');
    hold('b', 2, 'see', ['a1']);
    hold('c', 3, 'C');
    const { host, sendPrompt, enqueue } = queueingDaemon();
    const showQueue = () => {
      // The agent echoes attachments as markup in the text.
      enqueue('see\n[a1]', ['a1']);
      enqueue('typed since');
    };
    sendPrompt
      .mockResolvedValueOnce({ queued: false })
      .mockImplementationOnce(async () => {
        if (shown === 'before') showQueue();
        return { queued: true, queuedMessageId: 'q1' };
      })
      .mockRejectedValueOnce(LOST);

    await expect(sendHeldMessages(host, 'a')).rejects.toBe(LOST);
    if (shown === 'after') showQueue();
    await holdQueuedMessages(host);

    expect(heldTexts()).toEqual(['see\n[a1]', 'C', 'typed since']);
  },
);

it('keeps the order through several sends and stops', async () => {
  hold('a', 1, 'A');
  hold('b', 2, 'B');
  hold('c', 3, 'C');
  for (let round = 0; round < 2; round++) {
    const { host } = queueingDaemon();
    await sendHeldMessages(host, useHeldQueue.getState().byChat[CHAT]![0]!.messageId);
    await holdQueuedMessages(host);
    expect(heldTexts()).toEqual(['A', 'B', 'C']);
  }
});

it('does not take a message typed later for one with the same text the agent already took', async () => {
  hold('b', 2, 'again');
  hold('c', 3, 'C');
  const { host, sendPrompt } = queueingDaemon();
  sendPrompt
    .mockImplementationOnce(async () => {
      host.dispatch({ type: 'queued.snapshot', refs: [ref('q1', 1, { content: 'again' })] });
      return { queued: true, queuedMessageId: 'q1' };
    })
    .mockRejectedValueOnce(LOST);
  await expect(sendHeldMessages(host, 'b')).rejects.toBe(LOST);
  const twin = ref('q2', 0, { content: 'again', timestamp: '2026-11-24T11:00:00.000Z' });
  host.dispatch({ type: 'queued.snapshot', refs: [twin] });

  await holdQueuedMessages(host);

  expect(heldTexts()).toEqual(['C', 'again']);
});
