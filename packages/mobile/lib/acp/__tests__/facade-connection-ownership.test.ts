import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { completeHandshake, connected, harness } from './facade-kit';
import { flush, initializeResult } from './fake-socket';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it('does not dial an obsolete asynchronously resolved URL', async () => {
  let resolveOld!: (url: string) => void;
  let calls = 0;
  const h = harness({
    resolveUrl: () =>
      ++calls === 1
        ? new Promise((resolve) => {
            resolveOld = resolve;
          })
        : Promise.resolve('ws://new'),
  });
  const old = h.client.ensureConnected().catch(() => 'obsolete');
  h.client.disconnect();
  const fresh = h.client.ensureConnected();
  await flush();
  await completeHandshake(h.sockets[0]!);
  await fresh;
  resolveOld('ws://old');
  await old;
  expect(h.sockets).toHaveLength(1);
  expect(h.client.connected).toBe(true);
  expect(h.url()).toBe('ws://new');
  h.client.disconnect();
});

it('clears capabilities at connection loss and renegotiates despite an unchanged version', async () => {
  const h = await connected();
  const before = h.client.connectionGeneration;
  h.socket.serverClose();
  expect(h.client.mainframeCapabilities).toBeNull();
  expect(h.client.connectionGeneration).toBeGreaterThan(before);
  const fresh = h.client.ensureConnected();
  await flush();
  await completeHandshake(
    h.sockets[1]!,
    initializeResult({
      _meta: {
        '_mainframe.dev': { itemCreationMarkers: true, replayComplete: true },
      },
    }),
  );
  await fresh;
  expect(h.client.mainframeCapabilities).toEqual({ itemCreationMarkers: true, replayComplete: true });
  h.client.disconnect();
});

it('ignores captured callbacks and initialize continuations from a replaced socket', async () => {
  const onAuthRejected = vi.fn();
  const h = harness({ onAuthRejected });
  const old = h.client.ensureConnected().catch(() => 'obsolete');
  await flush();
  const socket = h.sockets[0]!;
  socket.open();
  await flush();
  const error = socket.onerror;
  const close = socket.onclose;
  const message = socket.onmessage;
  socket.receive({ jsonrpc: '2.0', id: 1, result: initializeResult() });
  h.client.disconnect();
  const fresh = h.client.ensureConnected();
  await flush();
  await completeHandshake(h.sockets[1]!);
  await fresh;
  const updates = vi.fn();
  h.client.onSessionUpdate(updates);
  error?.({ message: '401' });
  close?.();
  message?.({
    data: JSON.stringify({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        sessionId: 'chat',
        update: { sessionUpdate: 'state_update', state: 'running' },
      },
    }),
  });
  await old;
  expect(h.client.connected).toBe(true);
  expect(onAuthRejected).not.toHaveBeenCalled();
  expect(updates).not.toHaveBeenCalled();
  h.client.disconnect();
});

it('drains the actual connection before a new resume even without this chat receiving a gap', async () => {
  const { replayConnected, replyResume, marker } = await import('./facade-kit');
  const h = await replayConnected();
  const oldSettled = vi.fn();
  const old = h.client.resume('chat', '', undefined, { owner: {}, onSettled: oldSettled });
  replyResume(h.socket);
  const stale = h.socket.onmessage;
  const gap = vi.fn();
  h.client.onGap(gap);
  const nextConnection = h.client.connect();
  expect(oldSettled.mock.calls[0]?.[1]).toBe('disconnected');
  expect(gap).not.toHaveBeenCalled();
  await flush();
  await completeHandshake(h.sockets[1]!, initializeResult({ _meta: { '_mainframe.dev': { replayComplete: true } } }));
  await nextConnection;
  const settled = vi.fn();
  const fresh = h.client.resume('chat', '', undefined, { owner: {}, onSettled: settled });
  replyResume(h.sockets[1]!);
  stale?.({
    data: JSON.stringify({ jsonrpc: '2.0', method: '_mainframe.dev/replay_complete', params: { sessionId: 'chat' } }),
  });
  expect(settled).not.toHaveBeenCalled();
  marker(h.sockets[1]!);
  await Promise.all([old, fresh]);
  expect(settled.mock.calls[0]?.[1]).toBe('complete');
  h.client.disconnect();
});

it('settles an abandoned socket-open wait without waiting for a stale socket callback', async () => {
  const h = harness();
  const old = h.client.ensureConnected();
  const rejected = expect(old).rejects.toMatchObject({ message: expect.stringContaining('closed') });
  await flush();
  h.client.disconnect();
  await rejected;
  expect(h.sockets[0]!.closed).toBe(true);
});
