import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { RpcConnection, RpcError } from '../rpc-connection';
import { FakeSocket, resetFakeSockets } from './fake-socket';

function connection(): { rpc: RpcConnection; socket: FakeSocket } {
  const socket = new FakeSocket('ws://test/acp/claude');
  const rpc = new RpcConnection('ws://test/acp/claude', () => socket);
  return { rpc, socket };
}

async function opened(): Promise<{ rpc: RpcConnection; socket: FakeSocket }> {
  const { rpc, socket } = connection();
  const promise = rpc.open();
  socket.open();
  await promise;
  return { rpc, socket };
}

beforeEach(() => {
  resetFakeSockets();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => vi.restoreAllMocks());

describe('RpcConnection open', () => {
  it('resolves once the socket reports open', async () => {
    const { rpc, socket } = connection();
    const promise = rpc.open();

    socket.open();

    await expect(promise).resolves.toBeUndefined();
  });

  it('rejects with the socket error message when the upgrade fails', async () => {
    const { rpc, socket } = connection();
    const promise = rpc.open();

    socket.fail('Expected HTTP 101 response but was 401 Unauthorized');

    await expect(promise).rejects.toThrow(
      'acp connection failed to open: Expected HTTP 101 response but was 401 Unauthorized',
    );
  });

  it('rejects when the socket closes before opening', async () => {
    const { rpc, socket } = connection();
    const promise = rpc.open();

    socket.serverClose();

    await expect(promise).rejects.toThrow('acp connection closed before opening');
  });

  it('reports socket errors after opening without rejecting anything', async () => {
    const { rpc, socket } = connection();
    const errors: Array<string | undefined> = [];
    rpc.onError((message) => errors.push(message));
    const promise = rpc.open();
    socket.open();
    await promise;

    socket.fail('connection reset');

    expect(errors).toEqual(['connection reset']);
  });
});

describe('RpcConnection outbound frames', () => {
  it('writes a request with an incrementing numeric id', async () => {
    const { rpc, socket } = await opened();

    void rpc.sendRequest('initialize', { protocolVersion: 2 });
    void rpc.sendRequest('session/resume', { sessionId: 'chat_1' });

    expect(socket.sent).toEqual([
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: 2 } },
      { jsonrpc: '2.0', id: 2, method: 'session/resume', params: { sessionId: 'chat_1' } },
    ]);
  });

  it('omits params entirely when none are given', async () => {
    const { rpc, socket } = await opened();

    rpc.sendNotification('_mainframe.dev/ping');

    expect(socket.sent).toEqual([{ jsonrpc: '2.0', method: '_mainframe.dev/ping' }]);
  });

  it('writes a notification with no id', async () => {
    const { rpc, socket } = await opened();

    rpc.sendNotification('session/cancel', { sessionId: 'chat_1' });

    expect(socket.sent).toEqual([{ jsonrpc: '2.0', method: 'session/cancel', params: { sessionId: 'chat_1' } }]);
  });

  it('answers a daemon request under its id', async () => {
    const { rpc, socket } = await opened();

    rpc.respond('gate-req_001', { outcome: { outcome: 'selected', optionId: 'allow-once' } });

    expect(socket.sent).toEqual([
      {
        jsonrpc: '2.0',
        id: 'gate-req_001',
        result: { outcome: { outcome: 'selected', optionId: 'allow-once' } },
      },
    ]);
  });

  it('denies a gate with an error reply', async () => {
    const { rpc, socket } = await opened();

    rpc.respondError('gate-req_001', -32602, 'invalid params');

    expect(socket.sent).toEqual([
      { jsonrpc: '2.0', id: 'gate-req_001', error: { code: -32602, message: 'invalid params' } },
    ]);
  });

  it('rejects a request written while there is no socket', async () => {
    const { rpc } = connection();

    await expect(rpc.sendRequest('session/prompt', {})).rejects.toMatchObject({
      code: -32000,
      message: 'connection closed',
    });
  });
});

describe('RpcError.fromWire', () => {
  it('builds a readable Error from whatever the wire carried', () => {
    expect(RpcError.fromWire({ code: -32603 }).message).toBe('rpc error -32603');
    expect(RpcError.fromWire('boom')).toMatchObject({ code: -32603, message: 'rpc error -32603' });
    expect(RpcError.fromWire({ code: 5, message: 'bad', data: 1 })).toMatchObject({ code: 5, message: 'bad', data: 1 });
  });
});

describe('RpcConnection response correlation', () => {
  it('resolves the matching request with its result', async () => {
    const { rpc, socket } = await opened();
    const pending = rpc.sendRequest('session/prompt', { sessionId: 'chat_1' });

    socket.receive({ jsonrpc: '2.0', id: 1, result: { _meta: { '_mainframe.dev': { position: 2 } } } });

    await expect(pending).resolves.toEqual({ _meta: { '_mainframe.dev': { position: 2 } } });
  });

  it('rejects the matching request with an Error that carries the wire code and data', async () => {
    const { rpc, socket } = await opened();
    const pending = rpc.sendRequest('session/prompt', { sessionId: 'chat_404' });

    socket.receive({
      jsonrpc: '2.0',
      id: 1,
      error: { code: -32002, message: 'session unavailable: Chat chat_404 not running', data: { chatId: 'chat_404' } },
    });

    const error = await pending.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect(error).toMatchObject({
      code: -32002,
      message: 'session unavailable: Chat chat_404 not running',
      data: { chatId: 'chat_404' },
    });
  });

  it('keeps requests apart when replies arrive out of order', async () => {
    const { rpc, socket } = await opened();
    const first = rpc.sendRequest('a');
    const second = rpc.sendRequest('b');

    socket.receive({ jsonrpc: '2.0', id: 2, result: 'second' });
    socket.receive({ jsonrpc: '2.0', id: 1, result: 'first' });

    await expect(first).resolves.toBe('first');
    await expect(second).resolves.toBe('second');
  });

  it('ignores a reply for an id it is not waiting on', async () => {
    const { rpc, socket } = await opened();
    const pending = rpc.sendRequest('a');
    let settled = false;
    void pending.then(() => (settled = true));

    socket.receive({ jsonrpc: '2.0', id: 99, result: 'stray' });
    await Promise.resolve();

    expect(settled).toBe(false);
    socket.receive({ jsonrpc: '2.0', id: 1, result: 'mine' });
    await expect(pending).resolves.toBe('mine');
  });
});

describe('RpcConnection inbound dispatch', () => {
  it('routes a frame with both method and id to the request handler', async () => {
    const { rpc, socket } = await opened();
    const requests: unknown[] = [];
    const notifications: unknown[] = [];
    rpc.onRequest((r) => requests.push(r));
    rpc.onNotification((n) => notifications.push(n));

    socket.receive({ jsonrpc: '2.0', id: 'gate-req_001', method: 'session/request_permission', params: { a: 1 } });

    expect(requests).toEqual([
      { jsonrpc: '2.0', id: 'gate-req_001', method: 'session/request_permission', params: { a: 1 } },
    ]);
    expect(notifications).toEqual([]);
  });

  it('routes a null-id request as a request, not a notification', async () => {
    const { rpc, socket } = await opened();
    const requests: unknown[] = [];
    const notifications: unknown[] = [];
    rpc.onRequest((r) => requests.push(r));
    rpc.onNotification((n) => notifications.push(n));

    socket.receive({ jsonrpc: '2.0', id: null, method: 'session/request_permission' });

    expect(requests).toHaveLength(1);
    expect(notifications).toEqual([]);
  });

  it('routes a method frame with no id key to the notification handler', async () => {
    const { rpc, socket } = await opened();
    const notifications: unknown[] = [];
    rpc.onNotification((n) => notifications.push(n));

    socket.receive({ jsonrpc: '2.0', method: '_mainframe.dev/heartbeat', params: { sequence: 3 } });

    expect(notifications).toEqual([{ jsonrpc: '2.0', method: '_mainframe.dev/heartbeat', params: { sequence: 3 } }]);
  });

  it('drops a frame that is not JSON', async () => {
    const { rpc, socket } = await opened();
    const notifications: unknown[] = [];
    rpc.onNotification((n) => notifications.push(n));

    socket.receiveRaw('<not json>');

    expect(notifications).toEqual([]);
  });

  it('drops a JSON frame with no recognizable shape', async () => {
    const { rpc, socket } = await opened();
    const requests: unknown[] = [];
    const notifications: unknown[] = [];
    rpc.onRequest((r) => requests.push(r));
    rpc.onNotification((n) => notifications.push(n));

    socket.receive({ jsonrpc: '2.0', id: 1 });
    socket.receive([1, 2, 3]);

    expect(requests).toEqual([]);
    expect(notifications).toEqual([]);
  });

  it('drops a notification that fails JSON-RPC validation', async () => {
    const { rpc, socket } = await opened();
    const notifications: unknown[] = [];
    rpc.onNotification((n) => notifications.push(n));

    socket.receive({ jsonrpc: '1.0', method: '_mainframe.dev/heartbeat' });

    expect(notifications).toEqual([]);
  });
});
