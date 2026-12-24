import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../auth', () => ({
  getToken: vi.fn().mockResolvedValue('tok'),
  ensureAuthReady: vi.fn().mockResolvedValue(undefined),
  clearToken: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../token-store', () => ({
  getToken: vi.fn().mockResolvedValue('tok'),
  setToken: vi.fn().mockResolvedValue(undefined),
  clearToken: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: vi.fn().mockResolvedValue(null), setItem: vi.fn(), removeItem: vi.fn() },
}));
vi.mock('expo-crypto', () => ({ randomUUID: vi.fn(() => 'uuid') }));

class FakeWS {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSED = 3;
  static instances: FakeWS[] = [];
  readyState = 0;
  url: string;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(url: string) {
    this.url = url;
    FakeWS.instances.push(this);
  }
  send(m: string) {
    this.sent.push(m);
  }
  close() {
    this.readyState = 3;
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  serverClose() {
    this.readyState = FakeWS.CLOSED;
    this.onclose?.();
  }
}

import { DaemonClient } from '../daemon-client';
import { useServersStore } from '../../store/servers';

const seed = () => {
  useServersStore.setState({
    servers: [{ id: 's1', label: 'S', host: 'https://h.dev', pairedAt: 0 }],
    activeId: 's1',
    disconnected: [],
    status: {},
  });
};

beforeEach(() => {
  FakeWS.instances = [];
  vi.stubGlobal('WebSocket', FakeWS);
  seed();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('DaemonClient status machine', () => {
  it('goes connecting → connected and dials the ws host with a token', async () => {
    const client = new DaemonClient();
    await client.connectTo({ id: 's1', host: 'https://h.dev' });

    expect(useServersStore.getState().status.s1).toBe('connecting');
    const ws = FakeWS.instances[0]!;
    expect(ws.url).toBe('wss://h.dev?token=tok');

    ws.open();
    expect(useServersStore.getState().status.s1).toBe('connected');
    expect(client.connected).toBe(true);
  });

  it('marks unreachable and schedules a reconnect when the socket closes', async () => {
    vi.useFakeTimers();
    const client = new DaemonClient();
    await client.connectTo({ id: 's1', host: 'https://h.dev' });
    FakeWS.instances[0]!.open();
    FakeWS.instances[0]!.serverClose();

    expect(useServersStore.getState().status.s1).toBe('unreachable');
    expect(client.connected).toBe(false);

    await vi.advanceTimersByTimeAsync(600);
    expect(FakeWS.instances.length).toBe(2);
    client.disconnect();
    vi.useRealTimers();
  });

  it('markAuthRejected parks the server as needs-repair and does not reconnect', async () => {
    vi.useFakeTimers();
    const client = new DaemonClient();
    await client.connectTo({ id: 's1', host: 'https://h.dev' });
    FakeWS.instances[0]!.open();

    client.markAuthRejected();
    expect(useServersStore.getState().status.s1).toBe('needs-repair');
    expect(client.connected).toBe(false);

    FakeWS.instances[0]!.serverClose();
    await vi.advanceTimersByTimeAsync(6000);
    expect(FakeWS.instances.length).toBe(1);
    vi.useRealTimers();
  });

  it('connect() stays parked when the active server needs re-pair', async () => {
    useServersStore.getState().setStatus('s1', 'needs-repair');
    const client = new DaemonClient();
    await client.connect();
    expect(FakeWS.instances.length).toBe(0);
  });
});

it('connect() leaves a worker alone after the person disconnected it', async () => {
  useServersStore.setState({ disconnected: ['s1'] });
  await new DaemonClient().connect();
  expect(FakeWS.instances).toHaveLength(0);
});

describe('DaemonClient foreground wake', () => {
  async function openSocket() {
    vi.useFakeTimers();
    const client = new DaemonClient();
    await client.connect();
    const socket = FakeWS.instances[0]!;
    socket.open();
    return { client, socket };
  }

  it('keeps an acknowledged socket and skips the reconnect refresh', async () => {
    const { client, socket } = await openSocket();
    const refresh = vi.fn();
    const route = vi.fn();
    client.onConnectionChange((connected) => {
      if (connected) refresh();
    });
    client.onEvent(route);
    client.wake();
    client.wake();
    const frames = () => socket.sent.map((frame) => JSON.parse(frame));
    expect(frames()).toEqual([
      {
        type: 'subscribe',
        chatId: expect.stringMatching(/^__mobile_socket_probe__:/),
        offerSnapshotOnly: true,
      },
    ]);
    const { chatId } = frames()[0]!;
    socket.onmessage?.({ data: JSON.stringify({ type: 'worktree.offer.snapshot', chatId, offers: [] }) });
    socket.onmessage?.({ data: JSON.stringify({ type: 'subscribe:ack', chatId }) });
    expect(frames().slice(1)).toEqual([{ type: 'unsubscribe', chatId }]);
    await vi.advanceTimersByTimeAsync(6000);
    for (const replacement of FakeWS.instances.slice(1)) replacement.open();
    expect(FakeWS.instances).toHaveLength(1);
    expect(refresh).not.toHaveBeenCalled();
    expect(route).not.toHaveBeenCalled();
    client.disconnect();
  });

  it('gives a fresh probe its full deadline after returning again', async () => {
    const { client, socket } = await openSocket();
    client.wake();
    await vi.advanceTimersByTimeAsync(4_999);
    client.pause();
    await vi.advanceTimersByTimeAsync(60_000);
    client.wake();
    await vi.advanceTimersByTimeAsync(4_999);
    expect(FakeWS.instances).toHaveLength(1);
    expect(socket.sent).toHaveLength(2);
    const { chatId } = JSON.parse(socket.sent[1]!);
    socket.onmessage?.({ data: JSON.stringify({ type: 'subscribe:ack', chatId }) });
    await vi.advanceTimersByTimeAsync(1);
    expect(FakeWS.instances).toHaveLength(1);
    client.disconnect();
  });

  it.each(['silent', 'closed'])('reconnects a %s socket once', async (state) => {
    const { client, socket } = await openSocket();
    client.wake();
    if (state === 'closed') socket.serverClose();
    client.wake();
    await vi.advanceTimersByTimeAsync(6000);
    expect(FakeWS.instances).toHaveLength(2);
    const replacement = FakeWS.instances[1]!;
    replacement.open();
    client.disconnect();
  });

  it('cancels the old probe when switching while a new socket is connecting', async () => {
    const { client } = await openSocket();
    client.wake();
    await client.connectTo({ id: 's2', host: 'https://other.dev' });
    client.wake();
    await vi.advanceTimersByTimeAsync(6000);
    expect(FakeWS.instances).toHaveLength(2);
    expect(FakeWS.instances[1]?.url).toBe('wss://other.dev?token=tok');
    client.disconnect();
  });
});
