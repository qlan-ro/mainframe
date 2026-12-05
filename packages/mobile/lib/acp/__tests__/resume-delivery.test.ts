import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { marker, replayConnected, replyResume, update } from './facade-kit';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('selects a destination synchronously and releases catch-up to live after completion', async () => {
  const { client, socket } = await replayConnected();
  const events: string[] = [];
  client.onSessionUpdate((_id, _update, context) => events.push(context?.kind ?? 'live'));
  client.onQueueState((_id, _refs, context) => events.push(`queue:${context?.kind}`));
  const pending = client.resume(
    'chat',
    '',
    { type: 'start' },
    {
      owner: {},
      onReply: () => events.push('ready'),
      onSettled: (_record, outcome) => events.push(outcome),
    },
  );
  replyResume(socket);
  update(socket);
  socket.receive({
    jsonrpc: '2.0',
    method: 'session/update',
    params: {
      sessionId: 'chat',
      update: { sessionUpdate: 'state_update', state: 'idle' },
    },
  });
  socket.receive({ jsonrpc: '2.0', method: '_mainframe.dev/queue_state', params: { sessionId: 'chat', refs: [] } });
  expect(events).toEqual(['ready', 'replay', 'replay', 'queue:replay']);
  marker(socket);
  update(socket, 'chat', 'catch-up');
  await pending;
  expect(events).toEqual(['ready', 'replay', 'replay', 'queue:replay', 'complete', 'live']);
  client.disconnect();
});

it('keeps detached ownership while a new attachment awaits its reply', async () => {
  const { client, socket } = await replayConnected();
  const oldOwner = {};
  const oldSettled = vi.fn();
  const old = client.resume('chat', '', undefined, { owner: oldOwner, onSettled: oldSettled });
  replyResume(socket);
  client.detach('chat');
  const received: string[] = [];
  client.onSessionUpdate((_id, _update, context) => received.push(context?.kind ?? 'live'));
  const freshSettled = vi.fn();
  const fresh = client.resume('chat', '', undefined, { owner: {}, onSettled: freshSettled });
  update(socket);
  marker(socket);
  expect(received).toEqual(['discard']);
  expect(freshSettled).not.toHaveBeenCalled();
  replyResume(socket, 3);
  update(socket);
  marker(socket);
  await Promise.all([old, fresh]);
  expect(received).toEqual(['discard', 'replay']);
  expect(freshSettled.mock.calls[0]?.[1]).toBe('complete');
  expect(oldSettled.mock.calls.map((call) => call[1])).toEqual(['cancelled']);
  client.disconnect();
});

it('contains an invalid successful reply until its delivery boundary', async () => {
  const { client, socket } = await replayConnected();
  const received: string[] = [];
  client.onSessionUpdate((_id, _update, context) => received.push(context?.kind ?? 'live'));
  const settled = vi.fn();
  const pending = client.resume('chat', '', undefined, { owner: {}, onSettled: settled });
  const rejected = expect(pending).rejects.toThrow();
  socket.receive({ jsonrpc: '2.0', id: socket.sentId(1), result: null });
  update(socket);
  marker(socket);
  update(socket);
  await rejected;
  expect(received).toEqual(['discard', 'live']);
  expect(settled.mock.calls[0]?.[1]).toBe('invalid');
  client.disconnect();
});

it('never completes a partial delivery after unexpected pre-reply frames', async () => {
  const { client, socket } = await replayConnected();
  const outcomes: string[] = [];
  const ready = vi.fn();
  const pending = client.resume('chat', '', undefined, {
    owner: {},
    onReply: ready,
    onSettled: (_record, outcome) => outcomes.push(outcome),
  });
  update(socket);
  marker(socket);
  expect(outcomes).toEqual([]);
  replyResume(socket);
  marker(socket);
  await pending;
  expect(ready).not.toHaveBeenCalled();
  expect(outcomes).toEqual(['invalid']);
  client.disconnect();
});

it('retires a missing boundary as failed when a later ordered reply arrives', async () => {
  const { client, socket } = await replayConnected();
  const oldSettled = vi.fn();
  const freshReady = vi.fn();
  const freshSettled = vi.fn();
  const old = client.resume('chat', '', undefined, { owner: {}, onSettled: oldSettled });
  replyResume(socket);
  for (const sequence of [1, 3]) {
    socket.receive({ jsonrpc: '2.0', method: '_mainframe.dev/heartbeat', params: { sequence } });
  }
  const fresh = client.resume('chat', '', undefined, { owner: {}, onReply: freshReady, onSettled: freshSettled });
  replyResume(socket, 2);
  marker(socket);
  await Promise.all([old, fresh]);
  expect(oldSettled.mock.calls.map((call) => call[1])).toEqual(['superseded']);
  expect(freshReady.mock.calls[0]?.[0].recoveryNeeded).toBe(true);
  expect(freshSettled.mock.calls[0]?.[1]).toBe('complete');
  client.disconnect();
});

it('contains malformed completion until the next ordered delivery', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const { client, socket } = await replayConnected();
  const oldSettled = vi.fn();
  const freshSettled = vi.fn();
  const old = client.resume('chat', '', undefined, { owner: {}, onSettled: oldSettled });
  replyResume(socket);
  marker(socket, 'chat', 'invalid');
  const received: string[] = [];
  client.onSessionUpdate((_id, _update, context) => received.push(context?.kind ?? 'live'));
  update(socket);
  const fresh = client.resume('chat', '', undefined, { owner: {}, onSettled: freshSettled });
  replyResume(socket, 2);
  update(socket);
  marker(socket);
  await Promise.all([old, fresh]);
  expect(received).toEqual(['discard', 'replay']);
  expect(oldSettled.mock.calls.map((call) => call[1])).toEqual(['invalid']);
  expect(freshSettled.mock.calls[0]?.[1]).toBe('complete');
  client.disconnect();
});

it('removes rejected RPC ownership immediately without waiting for a marker', async () => {
  const { client, socket } = await replayConnected();
  const settled = vi.fn();
  const received: string[] = [];
  client.onSessionUpdate((_id, _update, context) => received.push(context?.kind ?? 'live'));
  const pending = client.resume('chat', '', undefined, { owner: {}, onSettled: settled });
  const rejected = expect(pending).rejects.toMatchObject({ code: -1 });
  socket.receive({ jsonrpc: '2.0', id: socket.sentId(1), error: { code: -1, message: 'rejected' } });
  update(socket);
  await rejected;
  expect(settled.mock.calls[0]?.[1]).toBe('rejected');
  expect(received).toEqual(['live']);
  client.disconnect();
});

it('does not settle on queue, wrong-session marker, or a post-reply timeout', async () => {
  const { client, socket } = await replayConnected();
  const settled = vi.fn();
  const pending = client.resume('chat', '', undefined, { owner: {}, onSettled: settled });
  replyResume(socket);
  socket.receive({ jsonrpc: '2.0', method: '_mainframe.dev/queue_state', params: { sessionId: 'chat', refs: [] } });
  marker(socket, 'other');
  await vi.advanceTimersByTimeAsync(120_000);
  expect(settled).not.toHaveBeenCalled();
  marker(socket, 'chat', true);
  await pending;
  expect(settled.mock.calls[0]?.[1]).toBe('aborted');
  client.disconnect();
});

it('uses queue completion only for a legacy negotiated connection', async () => {
  const { client, socket } = await replayConnected(false);
  const settled = vi.fn();
  const pending = client.resume('chat', '', undefined, { owner: {}, onSettled: settled });
  replyResume(socket);
  marker(socket);
  expect(settled).not.toHaveBeenCalled();
  socket.receive({ jsonrpc: '2.0', method: '_mainframe.dev/queue_state', params: { sessionId: 'chat', refs: [] } });
  await pending;
  expect(settled.mock.calls[0]?.[1]).toBe('complete');
  client.disconnect();
});

it('retains a cancelled pending owner through its delayed reply and suppresses disposed observers', async () => {
  const { client, socket } = await replayConnected();
  const owner = {};
  const ready = vi.fn();
  const settled = vi.fn();
  const old = client.resume('chat', '', undefined, { owner, onReply: ready, onSettled: settled });
  client.cancelResumeOwner(owner);
  const freshSettled = vi.fn();
  const fresh = client.resume('chat', '', undefined, { owner: {}, onSettled: freshSettled });
  replyResume(socket);
  marker(socket);
  expect(freshSettled).not.toHaveBeenCalled();
  replyResume(socket, 2);
  marker(socket);
  await Promise.all([old, fresh]);
  expect(ready).not.toHaveBeenCalled();
  expect(settled.mock.calls.map((call) => call[1])).toEqual(['cancelled']);
  expect(freshSettled.mock.calls[0]?.[1]).toBe('complete');
  client.disconnect();
});

it('keeps delivery frames contained when synchronous destination setup throws', async () => {
  const { client, socket } = await replayConnected();
  const received: string[] = [];
  const settled = vi.fn();
  client.onSessionUpdate((_id, _update, context) => received.push(context?.kind ?? 'live'));
  const pending = client.resume('chat', '', undefined, {
    owner: {},
    onReply: () => {
      throw new Error('setup');
    },
    onSettled: settled,
  });
  const rejected = expect(pending).rejects.toThrow('setup');
  replyResume(socket);
  update(socket);
  marker(socket);
  update(socket);
  await rejected;
  expect(received).toEqual(['discard', 'live']);
  expect(settled.mock.calls[0]?.[1]).toBe('invalid');
  client.disconnect();
});
