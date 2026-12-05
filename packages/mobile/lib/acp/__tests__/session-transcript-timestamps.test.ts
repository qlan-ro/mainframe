import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ChatSession } from '../session';
import { AcpItemAccumulator } from '../item-accumulator';
import { FakeSessionClient, fakeSink, replayReply } from './session-kit';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('bounds history traversal while preserving per-item replay timestamps and later updates', async () => {
  const getter = Object.getOwnPropertyDescriptor(AcpItemAccumulator.prototype, 'itemsInOrder')!.get!;
  let visited = 0;
  vi.spyOn(AcpItemAccumulator.prototype, 'itemsInOrder', 'get').mockImplementation(function (this: AcpItemAccumulator) {
    const items = getter.call(this);
    visited += items.length;
    return items;
  });
  const client = new FakeSessionClient();
  client.mainframeCapabilities = { replayComplete: true };
  client.resume.mockResolvedValue(replayReply(64));
  const sink = fakeSink();
  const session = new ChatSession('chat', sink);
  await session.attach(client);
  for (let index = 0; index < 64; index++) {
    vi.setSystemTime(new Date(Date.UTC(2026, 9, 2, 0, 0, index)));
    client.emitUpdate('chat', {
      sessionUpdate: 'agent_message',
      messageId: `item-${index}`,
      content: [{ type: 'text', text: `text-${index}` }],
    });
  }
  expect(visited).toBeLessThanOrEqual(64);
  client.emitReplayComplete('chat');
  expect(visited).toBeLessThanOrEqual(64 * 3);
  const messages = sink.publishTranscript.mock.lastCall![0].messages;
  expect(messages).toHaveLength(64);
  expect(messages[0]).toMatchObject({ id: 'item-0', timestamp: '2026-10-02T00:00:00.000Z' });
  expect(messages[63]).toMatchObject({ id: 'item-63', timestamp: '2026-10-02T00:01:03.000Z' });
  vi.setSystemTime(new Date('2026-10-03T00:00:00.000Z'));
  client.emitUpdate('chat', {
    sessionUpdate: 'agent_message',
    messageId: 'item-0',
    content: [{ type: 'text', text: 'updated' }],
  });
  await vi.advanceTimersByTimeAsync(64);
  expect(sink.setMessages.mock.lastCall![0][0]).toMatchObject({
    id: 'item-0',
    timestamp: '2026-10-02T00:00:00.000Z',
    content: [{ text: 'updated' }],
  });
  session.dispose();
});
