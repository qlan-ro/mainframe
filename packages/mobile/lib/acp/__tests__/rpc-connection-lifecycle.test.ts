import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { RpcConnection } from '../rpc-connection';
import { FakeSocket, flush, resetFakeSockets } from './fake-socket';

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

describe('RpcConnection shutdown', () => {
  it('rejects pending requests synchronously on close()', async () => {
    const { rpc } = await opened();
    const pending = rpc.sendRequest('session/resume');
    const outcome: unknown[] = [];
    void pending.catch((error: unknown) => outcome.push(error));

    rpc.close();
    await Promise.resolve();

    expect(outcome).toMatchObject([{ code: -32000, message: 'connection closed' }]);
  });

  it('closes the socket and stops reporting its close as a remote one', async () => {
    const { rpc, socket } = await opened();
    const onClose = vi.fn();
    rpc.onClose(onClose);

    rpc.close();

    expect(socket.closed).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('reports a remote close and rejects everything pending', async () => {
    const { rpc, socket } = await opened();
    const onClose = vi.fn();
    rpc.onClose(onClose);
    const pending = rpc.sendRequest('session/resume');

    socket.serverClose();

    await expect(pending).rejects.toMatchObject({ code: -32000, message: 'connection closed' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('RpcConnection request deadline', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('rejects a request that gets no reply within 30 seconds', async () => {
    const { rpc, socket } = connection();
    const open = rpc.open();
    socket.open();
    await open;
    const pending = rpc.sendRequest('session/resume');

    vi.advanceTimersByTime(29_999);
    const outcome: unknown[] = [];
    void pending.catch((error: unknown) => outcome.push(error));
    await Promise.resolve();
    expect(outcome).toEqual([]);

    vi.advanceTimersByTime(1);
    await Promise.resolve();

    expect(outcome).toMatchObject([{ code: -32000, message: 'request timed out' }]);
  });

  it('ignores a reply that arrives after the deadline', async () => {
    const { rpc, socket } = connection();
    const open = rpc.open();
    socket.open();
    await open;
    const pending = rpc.sendRequest('session/resume');
    const outcome: unknown[] = [];
    void pending.then((r) => outcome.push(['ok', r])).catch((error: unknown) => outcome.push(['err', error]));

    vi.advanceTimersByTime(30_000);
    socket.receive({ jsonrpc: '2.0', id: 1, result: 'late' });
    await flush();

    expect(outcome).toMatchObject([['err', { code: -32000, message: 'request timed out' }]]);
  });
});
