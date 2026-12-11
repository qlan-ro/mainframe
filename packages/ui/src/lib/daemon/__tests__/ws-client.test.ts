import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { DaemonTarget } from '@qlan-ro/mainframe-types';
import { setActiveDaemon } from '../active-daemon';
import { DaemonWsClient } from '../ws-client';

let sockets: FakeWebSocket[] = [];

class FakeWebSocket {
  readyState = 0;
  onopen: (() => void) | null = null;
  send = vi.fn();
  close = vi.fn();
  constructor(readonly url: string) {
    sockets.push(this);
  }
}

/** Where the active daemon points until the first health check finds its port. */
const UNSEEDED: DaemonTarget = {
  id: 'local',
  kind: 'local',
  label: 'Local',
  baseUrl: 'http://127.0.0.1:0',
  token: null,
};
const SEEDED = { ...UNSEEDED, baseUrl: 'http://127.0.0.1:31415' };

let client: DaemonWsClient;

beforeEach(() => {
  sockets = [];
  vi.stubGlobal('WebSocket', FakeWebSocket);
  setActiveDaemon(UNSEEDED);
  client = new DaemonWsClient();
  client.setPort(31415);
});

afterEach(() => {
  client.disconnect();
  vi.unstubAllGlobals();
});

it('opens no socket until the daemon’s port is known, then one that carries the messages sent meanwhile', () => {
  const subscribe = { type: 'subscribe', chatId: 'chat-1' } as const;
  client.connect();
  client.connect();
  client.send(subscribe);
  // A listener that re-subscribed on this still-unseeded notice would loop forever.
  setActiveDaemon({ ...UNSEEDED });
  expect(sockets).toEqual([]);

  setActiveDaemon(SEEDED);
  expect(sockets.map(({ url }) => url)).toEqual(['ws://127.0.0.1:31415']);
  const socket = sockets[0]!;
  expect(socket.send).not.toHaveBeenCalled();
  socket.readyState = 1;
  socket.onopen?.();
  expect(socket.send).toHaveBeenCalledExactlyOnceWith(JSON.stringify(subscribe));
});

it('a disconnect while waiting for the port cancels the connect', () => {
  client.connect();
  client.disconnect();
  setActiveDaemon(SEEDED);
  expect(sockets).toEqual([]);
});

it('connects to a remote daemon over wss with its token encoded', () => {
  setActiveDaemon({
    id: 'studio',
    kind: 'remote',
    label: 'Studio',
    baseUrl: 'https://studio.example.com',
    token: 'tok/en=val&other',
  });
  client.connect();
  expect(sockets.map(({ url }) => url)).toEqual(['wss://studio.example.com?token=tok%2Fen%3Dval%26other']);
});
