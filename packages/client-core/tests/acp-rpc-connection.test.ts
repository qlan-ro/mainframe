import { afterEach, expect, it, vi } from 'vitest';
import { RpcConnection } from '../src/acp-rpc-connection';
import { RpcError } from '../src/acp-rpc-error';
import { NotSentError } from '../src/not-sent-error';
import { FakeSocket } from './fake-socket';
import { runtime } from './runtime';

afterEach(() => vi.useRealTimers());

async function opened() {
  vi.useFakeTimers();
  const socket = new FakeSocket();
  const connection = new RpcConnection('ws://test', () => socket, runtime);
  const ready = connection.open();
  socket.open();
  await ready;
  return { socket, connection };
}

it('uses the socket error message when opening fails', async () => {
  const socket = new FakeSocket();
  const opening = new RpcConnection('ws://test', () => socket, runtime).open();
  socket.onerror?.({ message: 'connection refused' });
  await expect(opening).rejects.toThrow('connection refused');
});

it('sends a request, hands the reply to its observer, then later messages, then the caller, and drops the deadline', async () => {
  const { socket, connection } = await opened();
  const events: unknown[] = [];
  connection.onNotification(() => events.push('notification'));
  const settled = connection
    .sendRequest('initialize', {}, () => events.push('accepted'))
    .then((result) => events.push(result));
  expect(socket.sent).toEqual([{ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }]);
  socket.receive({ jsonrpc: '2.0', id: 1, result: { ok: true } });
  socket.receive({ jsonrpc: '2.0', method: 'next', params: {} });
  expect(events).toEqual(['accepted', 'notification']);
  expect(vi.getTimerCount()).toBe(0);
  await settled;
  expect(events).toEqual(['accepted', 'notification', { ok: true }]);
});

it('rejects once on an observer failure, and on an RPC error without calling the observer', async () => {
  const { socket, connection } = await opened();
  const throwing = vi.fn(() => {
    throw new Error('invalid initialization');
  });
  const unaccepted = expect(connection.sendRequest('initialize', {}, throwing)).rejects.toThrow(
    'invalid initialization',
  );
  expect(() => socket.receive({ jsonrpc: '2.0', id: 1, result: {} })).not.toThrow();
  await unaccepted;
  socket.receive({ jsonrpc: '2.0', id: 1, result: {} });
  expect(throwing).toHaveBeenCalledTimes(1);
  expect(vi.getTimerCount()).toBe(0);

  const observer = vi.fn();
  const refused = connection.sendRequest('initialize', {}, observer).catch((reason: unknown) => reason);
  socket.receive({ jsonrpc: '2.0', id: 2, error: { code: -32001, message: 'unsupported' } });
  expect(await refused).toBeInstanceOf(RpcError);
  expect(await refused).toMatchObject({ code: -32001, message: 'unsupported' });
  expect(observer).not.toHaveBeenCalled();
});

it('rejects an unanswered request at its deadline or on close, and says when it was never sent', async () => {
  const { connection } = await opened();
  const request = () => connection.sendRequest('session/prompt', {}).catch((reason: unknown) => reason);

  const lost = request();
  await vi.advanceTimersByTimeAsync(30_000);
  await expect(lost).resolves.toMatchObject({ code: -32000, message: 'request timed out' });

  const inFlight = request();
  connection.close();
  // It was written: the daemon may have it.
  expect(await inFlight).not.toBeInstanceOf(NotSentError);
  expect(await inFlight).toMatchObject({ code: -32000 });

  const late = await request();
  expect(late).toBeInstanceOf(NotSentError);
  expect(late).toMatchObject({ code: -32000 });
});
