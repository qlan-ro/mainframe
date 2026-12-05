import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ChatSession } from '../session';
import { FakeSessionClient, fakeSink, agentMessage, replayReply, idle } from './session-kit';

let client: FakeSessionClient;
let sink: ReturnType<typeof fakeSink>;
let session: ChatSession;
beforeEach(() => {
  vi.useFakeTimers();
  client = new FakeSessionClient();
  client.mainframeCapabilities = { replayComplete: true };
  client.resume.mockResolvedValue(replayReply(1));
  sink = fakeSink();
  session = new ChatSession('chat', sink);
});
afterEach(() => {
  session.detach();
  vi.useRealTimers();
});

it('retains discarded frame ownership across a new ChatSession until the old marker', async () => {
  await session.attach(client);
  session.detach();
  const nextSink = fakeSink();
  const next = new ChatSession('chat', nextSink);
  let release!: () => void;
  client.resume.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        release = () => resolve(replayReply(1));
      }),
  );
  const attach = next.attach(client);
  client.emitUpdate('chat', agentMessage('old', 'discard'));
  client.emitQueueState('chat', []);
  client.emitReplayComplete('chat');
  expect(nextSink.publishTranscript).not.toHaveBeenCalled();
  release();
  await attach;
  client.emitUpdate('chat', agentMessage('new', 'keep'));
  client.emitReplayComplete('chat');
  expect(nextSink.publishTranscript.mock.lastCall![0].messages.map((m) => m.id)).toEqual(['new']);
  next.detach();
  expect(client.listenerCount).toBe(0);
});

it('consumes a delayed old reply and marker without publishing into the new attachment', async () => {
  let release!: () => void;
  client.resume.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        release = () => resolve(replayReply(1));
      }),
  );
  const old = session.attach(client);
  session.detach();
  let releaseNew!: () => void;
  client.resume.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        releaseNew = () => resolve(replayReply(1));
      }),
  );
  const fresh = session.attach(client);
  release();
  await old;
  client.emitUpdate('chat', agentMessage('old', 'discard'));
  client.emitReplayComplete('chat');
  expect(sink.publishTranscript).not.toHaveBeenCalled();
  releaseNew();
  await fresh;
  client.emitUpdate('chat', agentMessage('new', 'keep'));
  client.emitReplayComplete('chat');
  expect(sink.publishTranscript.mock.lastCall![0].messages.map((m) => m.id)).toEqual(['new']);
});

it('rejects stale refresh callbacks when the shared connection changes before gap', async () => {
  await session.attach(client);
  client.emitReplayComplete('chat');
  sink.setMessages.mockClear();
  client.emitUpdate('chat', agentMessage('old', 'old connection'));
  client.replaceConnection();
  await vi.advanceTimersByTimeAsync(0);
  expect(sink.setMessages).not.toHaveBeenCalled();
  client.emitGap();
  await vi.advanceTimersByTimeAsync(0);
  client.emitUpdate('chat', agentMessage('fresh', 'new connection'));
  client.emitReplayComplete('chat');
  expect(sink.publishTranscript.mock.lastCall![0].messages.map((m) => m.id)).toEqual(['fresh']);
});

it('drops partial replay frames on a same-socket gap while waiting for the next reply', async () => {
  await session.attach(client);
  client.emitUpdate('chat', agentMessage('A', 'accepted'));
  client.emitUpdate('chat', idle());
  client.emitReplayComplete('chat');
  client.resume.mockResolvedValue(replayReply(1, true));
  await session.attach(client);
  client.emitUpdate('chat', agentMessage('B', 'partial'));
  let release!: () => void;
  client.resume.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        release = () => resolve(replayReply(1, true));
      }),
  );
  client.emitGap();
  client.emitUpdate('chat', agentMessage('stale', 'discard'));
  client.emitReplayComplete('chat');
  expect(sink.publishTranscript).toHaveBeenCalledOnce();
  release();
  await vi.advanceTimersByTimeAsync(0);
  client.emitUpdate('chat', agentMessage('C', 'replacement'));
  client.emitReplayComplete('chat');
  expect(sink.publishTranscript.mock.lastCall![0].messages.map((m) => m.id)).toEqual(['C']);
});

it('ignores unrelated completion and removes listeners and scheduled work on detach', async () => {
  await session.attach(client);
  const baseline = client.listenerCount;
  client.emitUpdate('chat', agentMessage('A', 'partial'));
  client.emitReplayComplete('other');
  await vi.advanceTimersByTimeAsync(1000);
  expect(sink.publishTranscript).not.toHaveBeenCalled();
  expect(baseline).toBe(8);
  session.detach();
  client.emitReplayComplete('chat');
  await vi.advanceTimersByTimeAsync(60_000);
  expect(client.listenerCount).toBe(0);
  expect(sink.publishTranscript).not.toHaveBeenCalled();
});

it('recovers a same-socket gap after the initial reply even before its first marker', async () => {
  await session.attach(client);
  client.emitUpdate('chat', agentMessage('partial', 'old'));
  client.emitGap();
  await vi.advanceTimersByTimeAsync(0);
  expect(client.resume).toHaveBeenCalledTimes(2);
  client.emitUpdate('chat', agentMessage('fresh', 'replacement'));
  client.emitReplayComplete('chat');
  expect(sink.publishTranscript.mock.lastCall![0].messages.map((m) => m.id)).toEqual(['fresh']);
});
