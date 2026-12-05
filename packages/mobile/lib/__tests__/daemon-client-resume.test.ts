import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../auth', () => ({
  getToken: vi.fn().mockResolvedValue('tok'),
  ensureAuthReady: vi.fn().mockResolvedValue(undefined),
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
vi.mock('../api', () => ({ resumeChatRest: vi.fn().mockResolvedValue(undefined) }));

class FakeWS {
  static OPEN = 1;
  readyState = 1;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  send(m: string) {
    this.sent.push(m);
  }
  close() {}
}

import { DaemonClient } from '../daemon-client';
import { resumeChatRest } from '../api';
import { useServersStore } from '../../store/servers';

beforeEach(() => {
  useServersStore.setState({
    servers: [{ id: 's1', label: 'S', host: 'https://h.dev', pairedAt: 0 }],
    activeId: 's1',
    status: {},
  });
  vi.mocked(resumeChatRest).mockReset().mockResolvedValue(undefined);
  vi.stubGlobal('WebSocket', FakeWS);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function connected() {
  const client = new DaemonClient();
  await client.connectTo({ id: 's1', host: 'https://h.dev' });
  const ws = (client as unknown as { ws: FakeWS }).ws;
  return { client, ws };
}

describe('DaemonClient.resumeChatForViewing', () => {
  it('subscribes and asks for the transcript-ready response with the initial window', async () => {
    const { client, ws } = await connected();

    await client.resumeChatForViewing('chat-1');

    expect(ws.sent.map((m) => JSON.parse(m))).toContainEqual({ type: 'subscribe', chatId: 'chat-1' });
    expect(resumeChatRest).toHaveBeenCalledWith('chat-1', { waitFor: 'transcript', initialWindow: true });
  });

  it('does not wait for the subscribe ack before the REST call', async () => {
    const { client } = await connected();

    // No `subscribe:ack` is ever delivered: the call must still go out.
    await client.resumeChatForViewing('chat-1');

    expect(resumeChatRest).toHaveBeenCalledTimes(1);
  });

  it('rejects when the request fails so the caller can attach anyway', async () => {
    vi.mocked(resumeChatRest).mockRejectedValue(new Error('HTTP 503'));
    const { client } = await connected();

    await expect(client.resumeChatForViewing('chat-1')).rejects.toThrow('HTTP 503');
  });

  it('leaves the older resumeChat on the plain, full-lifecycle request', async () => {
    const { client, ws } = await connected();
    client.resumeChat('chat-1');
    const subscribe = (JSON.parse(ws.sent[0]!) as { type: string }).type;
    expect(subscribe).toBe('subscribe');
    (client as unknown as { resolveSubscribeAck(id: string): void }).resolveSubscribeAck('chat-1');

    await vi.waitFor(() => expect(resumeChatRest).toHaveBeenCalledWith('chat-1'));
  });
});
