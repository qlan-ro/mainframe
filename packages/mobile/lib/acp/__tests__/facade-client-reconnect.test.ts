import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { flush, initializeResult, resetFakeSockets } from './fake-socket';
import { completeHandshake, connected, harness, type Harness } from './facade-kit';

const heartbeat = (sequence: number) => ({
  jsonrpc: '2.0',
  method: '_mainframe.dev/heartbeat',
  params: { sequence },
});

/** Lets the reconnect timer fire and the redial reach `createSocket`. */
async function advance(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
  await flush();
}

/** Fails the socket at `index` before it ever opens, the way a refused upgrade does. */
async function failDial(h: Harness, index: number, message: string): Promise<void> {
  h.sockets[index]!.fail(message);
  await flush();
}

beforeEach(() => {
  vi.useFakeTimers();
  resetFakeSockets();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('AcpFacadeClient heartbeat gaps', () => {
  it('fires the gap listeners when the heartbeat sequence jumps', async () => {
    const { client, socket } = await connected();
    const onGap = vi.fn();
    client.onGap(onGap);

    socket.receive(heartbeat(1));
    socket.receive(heartbeat(2));
    expect(onGap).not.toHaveBeenCalled();

    socket.receive(heartbeat(5));

    expect(onGap).toHaveBeenCalledTimes(1);
  });

  it('fires the gap listeners after two advertised intervals of silence', async () => {
    const { client } = await connected();
    const onGap = vi.fn();
    client.onGap(onGap);

    await advance(29_999);
    expect(onGap).not.toHaveBeenCalled();

    await advance(1);
    expect(onGap).toHaveBeenCalledTimes(1);
  });

  it('falls back to a 15-second interval when the daemon advertises none', async () => {
    const h = harness();
    const pending = h.client.ensureConnected();
    await flush();
    await completeHandshake(h.sockets[0]!, initializeResult({ _meta: {} }));
    await pending;
    const onGap = vi.fn();
    h.client.onGap(onGap);

    await advance(30_000);

    expect(onGap).toHaveBeenCalledTimes(1);
  });

  it('stops watching once the client is disconnected', async () => {
    const { client } = await connected();
    const onGap = vi.fn();
    client.onGap(onGap);

    client.disconnect();
    await advance(120_000);

    expect(onGap).not.toHaveBeenCalled();
  });

  it('stops delivering to a gap listener that unsubscribed', async () => {
    const { client, socket } = await connected();
    const onGap = vi.fn();
    client.onGap(onGap)();

    socket.receive(heartbeat(1));
    socket.receive(heartbeat(9));

    expect(onGap).not.toHaveBeenCalled();
  });
});

describe('AcpFacadeClient reconnect', () => {
  it('redials one second after the socket dies, and not before', async () => {
    const { sockets, socket } = await connected();

    socket.serverClose();
    await advance(999);
    expect(sockets).toHaveLength(1);

    await advance(1);
    expect(sockets).toHaveLength(2);
  });

  it('fires the gap listeners only once the reconnect handshake lands', async () => {
    const h = await connected();
    const onGap = vi.fn();
    h.client.onGap(onGap);

    h.socket.serverClose();
    await advance(1_000);
    expect(onGap).not.toHaveBeenCalled();

    await completeHandshake(h.sockets[1]!);
    await flush();

    expect(onGap).toHaveBeenCalledTimes(1);
    expect(h.client.connected).toBe(true);
  });

  it('backs off 1s, 2s, 4s, 8s and caps at 15s between failed redials', async () => {
    const h = await connected();
    h.socket.serverClose();

    for (const [index, delay] of [1_000, 2_000, 4_000, 8_000, 15_000, 15_000].entries()) {
      await advance(delay - 1);
      expect(h.sockets).toHaveLength(index + 1);

      await advance(1);
      expect(h.sockets).toHaveLength(index + 2);
      await failDial(h, index + 1, 'boom');
    }
  });

  it('restarts the backoff at one second after a successful reconnect', async () => {
    const h = await connected();

    h.socket.serverClose();
    await advance(1_000);
    await failDial(h, 1, 'boom');
    await advance(2_000);
    await completeHandshake(h.sockets[2]!);
    await flush();

    h.sockets[2]!.serverClose();
    await advance(999);
    expect(h.sockets).toHaveLength(3);
    await advance(1);
    expect(h.sockets).toHaveLength(4);
  });

  it('never redials after an explicit disconnect', async () => {
    const { client, sockets, socket } = await connected();

    client.disconnect();
    socket.serverClose();
    await advance(120_000);

    expect(sockets).toHaveLength(1);
    expect(client.connected).toBe(false);
  });

  it('ignores the close of a socket it already replaced', async () => {
    const h = await connected();
    h.socket.serverClose();
    await advance(1_000);
    await completeHandshake(h.sockets[1]!);
    await flush();

    h.socket.serverClose();
    await advance(120_000);

    expect(h.sockets).toHaveLength(2);
    expect(h.client.connected).toBe(true);
  });
});

describe('AcpFacadeClient auth rejection', () => {
  it('reports a 401 upgrade once and stops reconnecting', async () => {
    const onAuthRejected = vi.fn();
    const h = await connected({ onAuthRejected });

    h.socket.serverClose();
    await advance(1_000);
    await failDial(h, 1, 'Expected HTTP 101 response but was 401 Unauthorized');
    await advance(120_000);

    expect(onAuthRejected).toHaveBeenCalledTimes(1);
    expect(h.sockets).toHaveLength(2);
  });

  it('keeps reconnecting after a non-auth socket error', async () => {
    const onAuthRejected = vi.fn();
    const h = await connected({ onAuthRejected });

    h.socket.serverClose();
    await advance(1_000);
    await failDial(h, 1, 'Expected HTTP 101 response but was 503 Service Unavailable');
    await advance(2_000);

    expect(onAuthRejected).not.toHaveBeenCalled();
    expect(h.sockets).toHaveLength(3);
  });

  it('refuses a first connection rejected with 401 without scheduling a redial', async () => {
    const onAuthRejected = vi.fn();
    const h = harness({ onAuthRejected });
    const pending = h.client.ensureConnected();
    await flush();

    h.sockets[0]!.fail('Expected HTTP 101 response but was 401 Unauthorized');
    await expect(pending).rejects.toThrow();
    await advance(120_000);

    expect(onAuthRejected).toHaveBeenCalledTimes(1);
    expect(h.sockets).toHaveLength(1);
  });
});

describe('AcpFacadeClient wake', () => {
  it('keeps a fresh connection without replay or redial', async () => {
    const { client, sockets } = await connected();
    const onGap = vi.fn();
    client.onGap(onGap);

    client.wake();

    expect(onGap).not.toHaveBeenCalled();
    expect(sockets).toHaveLength(1);
  });

  it('redials a dead connection', async () => {
    const h = await connected();
    h.client.disconnect();

    h.client.wake();
    await flush();

    expect(h.sockets).toHaveLength(2);
  });

  it('does nothing for a client the daemon refused to authenticate', async () => {
    const h = harness({ onAuthRejected: vi.fn() });
    const pending = h.client.ensureConnected();
    await flush();
    h.sockets[0]!.fail('Expected HTTP 101 response but was 401 Unauthorized');
    await expect(pending).rejects.toThrow();

    h.client.wake();
    await advance(120_000);

    expect(h.sockets).toHaveLength(1);
  });

  it('schedules a retry when the wake redial fails', async () => {
    const h = await connected();
    h.client.disconnect();

    h.client.wake();
    await flush();
    await failDial(h, 1, 'boom');
    await advance(1_000);

    expect(h.sockets).toHaveLength(3);
  });
});

describe('AcpFacadeClient pending requests on a dead socket', () => {
  it('rejects an in-flight request when the connection dies', async () => {
    const { client, socket } = await connected();
    const pending = client.resume('chat_1', '');
    await flush();

    socket.serverClose();

    await expect(pending).rejects.toMatchObject({ code: -32000, message: 'connection closed' });
  });

  it('refuses a prompt once the connection is gone', async () => {
    const { client, socket } = await connected();

    socket.serverClose();

    await expect(client.prompt('chat_1', 'hi')).rejects.toThrow('[acp] not connected');
  });
});
