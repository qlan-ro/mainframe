import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { DisplayMessage, QueuedMessageRef, SessionUpdate } from '@qlan-ro/mainframe-types';
import { ChatSession } from '../session';
import { FakeSessionClient, fakeSink, running } from './session-kit';

let client: FakeSessionClient;
let sink: ReturnType<typeof fakeSink>;
let session: ChatSession;

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  client = new FakeSessionClient();
  sink = fakeSink();
  session = new ChatSession('chat_1', sink);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const ref = (messageId: string, content: string): QueuedMessageRef => ({
  chatId: 'chat_1',
  messageId,
  uuid: messageId,
  content,
  timestamp: '2026-09-01T10:00:00.000Z',
});

/** The daemon's echo of a dequeued prompt: the queued ref's id becomes the user item and its container. */
const userMessage = (messageId: string, text: string): SessionUpdate => ({
  sessionUpdate: 'user_message',
  messageId,
  content: [{ type: 'text', text }],
  _meta: { '_mainframe.dev': { containerId: messageId, created: true, timestamp: '2026-09-01T10:00:00.000Z' } },
});

const flush = () => vi.advanceTimersByTimeAsync(0);

/** Every list the session handed the store, so a transient duplicate between two frames cannot hide. */
function everyPublishedList(): DisplayMessage[][] {
  return sink.setMessages.mock.calls.map((call) => call[0] as DisplayMessage[]);
}

describe('ChatSession prompts queued by another client', () => {
  it('never shows a dequeued prompt twice while the queue snapshot is still catching up', async () => {
    await session.attach(client);
    client.emitUpdate('chat_1', running());
    client.emitQueueState('chat_1', [ref('q_1', 'first'), ref('q_2', 'second'), ref('q_3', 'third')]);
    await flush();

    // The daemon dequeues in order: user item first, the shrunken queue_state a frame later.
    client.emitUpdate('chat_1', userMessage('q_1', 'first'));
    await flush();
    client.emitQueueState('chat_1', [ref('q_2', 'second'), ref('q_3', 'third')]);
    await flush();
    client.emitUpdate('chat_1', userMessage('q_2', 'second'));
    await flush();
    client.emitQueueState('chat_1', [ref('q_3', 'third')]);
    await flush();
    client.emitUpdate('chat_1', userMessage('q_3', 'third'));
    await flush();
    client.emitQueueState('chat_1', []);
    await flush();

    for (const list of everyPublishedList()) {
      const ids = list.map((m) => m.id);
      expect(new Set(ids).size, `duplicate ids in ${JSON.stringify(ids)}`).toBe(ids.length);
    }
    const last = everyPublishedList().at(-1)!;
    expect(last.map((m) => [m.id, m.metadata?.queued ?? false])).toEqual([
      ['q_1', false],
      ['q_2', false],
      ['q_3', false],
    ]);
  });
});
