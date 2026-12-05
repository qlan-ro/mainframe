import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ChatSession } from '../session';
import { FakeSessionClient, fakeSink, agentMessage, replayReply, idle } from './session-kit';

let client: FakeSessionClient;
let sink: ReturnType<typeof fakeSink>;
let session: ChatSession;
beforeEach(async () => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  client = new FakeSessionClient();
  client.mainframeCapabilities = { replayComplete: true };
  client.resume.mockResolvedValue(replayReply(1));
  sink = fakeSink();
  session = new ChatSession('chat', sink);
  await session.attach(client);
  client.emitUpdate('chat', agentMessage('A', 'accepted'));
  client.emitUpdate('chat', idle());
  client.emitReplayComplete('chat');
});
afterEach(() => {
  session.detach();
  vi.useRealTimers();
  vi.restoreAllMocks();
});
const ids = () => sink.publishTranscript.mock.lastCall![0].messages.map((m) => m.id);

it('preserves accepted content and cursor through an aborted full replay', async () => {
  client.resume.mockResolvedValue(replayReply(2, true));
  await session.attach(client);
  client.emitUpdate('chat', agentMessage('B', 'partial'));
  client.emitUpdate('chat', idle());
  client.emitReplayComplete('chat', true);
  expect(ids()).toEqual(['A']);
  await session.attach(client);
  expect(client.cursor(2)).toEqual({ type: 'item', itemId: 'A' });
});

it('freezes a cursor through incremental replay and requests full recovery on abort', async () => {
  await session.attach(client);
  client.emitUpdate('chat', agentMessage('B', 'incremental'));
  client.emitUpdate('chat', idle());
  client.emitReplayComplete('chat', true);
  await vi.advanceTimersByTimeAsync(0);
  expect(client.cursor(2)).toEqual({ type: 'start' });
  await session.attach(client);
  expect(client.cursor(3)).toEqual({ type: 'item', itemId: 'A' });
});

it('excludes explicit streaming segments, unfinished tools and queued prompts from a cursor', async () => {
  const streaming = agentMessage('stream', 'partial');
  streaming._meta = { '_mainframe.dev': { streaming: true } };
  client.emitUpdate('chat', streaming);
  client.emitUpdate('chat', {
    sessionUpdate: 'tool_call_update',
    toolCallId: 'tool',
    title: 'Bash',
    status: 'in_progress',
  });
  client.emitQueueState('chat', [
    { messageId: 'queue', chatId: 'chat', uuid: 'q', content: 'later', timestamp: 'now' },
  ]);
  client.emitUpdate('chat', idle());
  await session.attach(client);
  expect(client.cursor(1)).toEqual({ type: 'item', itemId: 'A' });
});

it('keeps accepted content at reply and completion empty guards but accepts nonempty count mismatch', async () => {
  client.resume.mockResolvedValue(replayReply(0, true));
  await session.attach(client);
  client.emitReplayComplete('chat');
  expect(ids()).toEqual(['A']);
  client.resume.mockResolvedValue(replayReply(5, true));
  await session.attach(client);
  client.emitReplayComplete('chat');
  expect(ids()).toEqual(['A']);
  await session.attach(client);
  client.emitUpdate('chat', agentMessage('B', 'one of five'));
  client.emitReplayComplete('chat');
  expect(ids()).toEqual(['B']);
});

it('clear publishes empty immediately and old pre-clear frames cannot restore it', async () => {
  client.resume.mockResolvedValue(replayReply(2, true));
  await session.attach(client);
  client.emitUpdate('chat', agentMessage('B', 'partial'));
  let release!: () => void;
  client.resume.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        release = () => resolve(replayReply(0));
      }),
  );
  client.emitTranscriptCleared('chat');
  expect(ids()).toEqual([]);
  client.emitUpdate('chat', agentMessage('old', 'discard'));
  client.emitReplayComplete('chat');
  expect(ids()).toEqual([]);
  release();
  await vi.advanceTimersByTimeAsync(0);
  client.emitReplayComplete('chat');
  expect(ids()).toEqual([]);
  expect(client.cursor(2)).toEqual({ type: 'start' });
});

it.each([true, false])(
  'treats itemCount zero as diagnostic when a valid replacement arrives (markers=%s)',
  async (replayComplete) => {
    client.mainframeCapabilities = { replayComplete };
    client.resume.mockResolvedValue(replayReply(0, true));
    await session.attach(client);
    client.emitUpdate('chat', agentMessage('B', 'valid replacement'));
    if (replayComplete) client.emitReplayComplete('chat');
    else client.emitQueueState('chat', []);
    expect(ids()).toEqual(['B']);
  },
);

it('restores a legacy full replay that unexpectedly ends empty', async () => {
  client.mainframeCapabilities = { replayComplete: false };
  client.resume.mockResolvedValue(replayReply(3, true));
  await session.attach(client);
  client.emitQueueState('chat', []);
  expect(ids()).toEqual(['A']);
});
