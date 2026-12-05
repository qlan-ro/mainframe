import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ChatSession } from '../session';
import { FullReplayRetry } from '../full-replay';
import { FakeSessionClient, fakeSink, replayReply } from './session-kit';

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('cancellation prevents an outstanding failure from scheduling another retry', async () => {
  let reject!: (error: Error) => void;
  const replay = vi.fn(
    () =>
      new Promise<void>((_, no) => {
        reject = no;
      }),
  );
  const retry = new FullReplayRetry(replay, () => 'chat');
  retry.requestResync();
  retry.cancel();
  reject(new Error('late failure'));
  await vi.advanceTimersByTimeAsync(60_000);
  expect(replay).toHaveBeenCalledOnce();
});

it('keeps failure backoff across success replies until the replay boundary', async () => {
  const client = new FakeSessionClient();
  client.mainframeCapabilities = { replayComplete: true };
  const session = new ChatSession('chat', fakeSink());
  await session.attach(client);
  client.emitReplayComplete('chat');
  client.emitResync('chat');
  await vi.advanceTimersByTimeAsync(0);
  client.emitReplayComplete('chat', true);
  await vi.advanceTimersByTimeAsync(1000);
  expect(client.resume).toHaveBeenCalledTimes(3);
  client.emitReplayComplete('chat', true);
  await vi.advanceTimersByTimeAsync(1999);
  expect(client.resume).toHaveBeenCalledTimes(3);
  await vi.advanceTimersByTimeAsync(1);
  expect(client.resume).toHaveBeenCalledTimes(4);
  session.detach();
});

it('coalesces unknown items during a resume and holds the next attempt for cooldown', async () => {
  const client = new FakeSessionClient();
  client.mainframeCapabilities = { replayComplete: true, itemCreationMarkers: true };
  const session = new ChatSession('chat', fakeSink());
  await session.attach(client);
  const unknown = () =>
    client.emitUpdate('chat', {
      sessionUpdate: 'agent_message_chunk',
      messageId: 'missing',
      content: { type: 'text', text: 'x' },
    });
  unknown();
  unknown();
  expect(client.resume).toHaveBeenCalledOnce();
  client.emitReplayComplete('chat');
  await vi.advanceTimersByTimeAsync(0);
  expect(client.resume).toHaveBeenCalledTimes(2);
  unknown();
  client.emitReplayComplete('chat');
  await vi.advanceTimersByTimeAsync(1999);
  expect(client.resume).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(1);
  expect(client.resume).toHaveBeenCalledTimes(3);
  session.detach();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(client.resume).toHaveBeenCalledTimes(3);
});

it('detachment silences a pending automatic resume rejection', async () => {
  const client = new FakeSessionClient();
  const session = new ChatSession('chat', fakeSink());
  await session.attach(client);
  client.emitQueueState('chat', []);
  let reject!: (error: Error) => void;
  client.resume.mockImplementationOnce(
    () =>
      new Promise((_, no) => {
        reject = no;
      }),
  );
  client.emitResync('chat');
  session.detach();
  reject(new Error('late RPC'));
  await vi.advanceTimersByTimeAsync(60_000);
  expect(client.resume).toHaveBeenCalledTimes(2);
  client.resume.mockResolvedValue(replayReply(0));
});

it('does not fire an armed retry on a replaced connection before its gap arrives', async () => {
  const client = new FakeSessionClient();
  const session = new ChatSession('chat', fakeSink());
  await session.attach(client);
  client.emitQueueState('chat', []);
  client.resume.mockRejectedValueOnce(new Error('busy'));
  client.emitResync('chat');
  await vi.advanceTimersByTimeAsync(0);
  client.replaceConnection();
  await vi.advanceTimersByTimeAsync(1000);
  expect(client.resume).toHaveBeenCalledTimes(2);
  session.detach();
});

it('restarts failure delay at one second when a clear supersedes a failing replay', async () => {
  const rejectors: Array<(error: Error) => void> = [];
  const replay = vi.fn(() => new Promise<void>((_, no) => rejectors.push(no)));
  const retry = new FullReplayRetry(replay, () => 'chat');
  retry.requestResync();
  retry.requestWipe();
  rejectors[0]!(new Error('obsolete'));
  await vi.advanceTimersByTimeAsync(0);
  expect(replay).toHaveBeenCalledTimes(2);
  rejectors[1]!(new Error('first clear failure'));
  await vi.advanceTimersByTimeAsync(999);
  expect(replay).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(1);
  expect(replay).toHaveBeenCalledTimes(3);
  retry.cancel();
});

it('lets resync override missing-item cooldown and clear supersede both', async () => {
  const client = new FakeSessionClient();
  client.mainframeCapabilities = { replayComplete: true, itemCreationMarkers: true };
  const session = new ChatSession('chat', fakeSink());
  await session.attach(client);
  client.emitReplayComplete('chat');
  client.emitUpdate('chat', {
    sessionUpdate: 'agent_message_chunk',
    messageId: 'missing',
    content: { type: 'text', text: 'x' },
  });
  await vi.advanceTimersByTimeAsync(0);
  client.emitReplayComplete('chat');
  await vi.advanceTimersByTimeAsync(0);
  client.emitResync('chat');
  await vi.advanceTimersByTimeAsync(0);
  expect(client.resume).toHaveBeenCalledTimes(3);
  client.emitTranscriptCleared('chat');
  await vi.advanceTimersByTimeAsync(0);
  expect(client.resume).toHaveBeenCalledTimes(4);
  client.emitReplayComplete('chat');
  await vi.advanceTimersByTimeAsync(60_000);
  expect(client.resume).toHaveBeenCalledTimes(4);
  session.detach();
});
