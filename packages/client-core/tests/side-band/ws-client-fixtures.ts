import { vi } from 'vitest';
import { DaemonWsClient } from '../../src/side-band/ws-client';

// ---------------------------------------------------------------------------
// FakeWebSocket records each connection so tests can deliver frames and close events.
// ---------------------------------------------------------------------------

type MessageEvent = { data: string | ArrayBuffer };

export class FakeWebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;

  readyState: number = FakeWebSocket.CONNECTING;
  onopen: (() => void) | null = null;
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  // vi.fn() returns a spy that is callable AND carries .mock / .mockClear etc.
  // We cast to the plain function type for the `send` property (which is what
  // the source calls), but keep a reference under `sendSpy` for assertions.
  sendSpy = vi.fn<(data: string) => void>();
  send: (data: string) => void = this.sendSpy as unknown as (data: string) => void;

  // Exposed so tests can simulate close without triggering reconnect via the
  // intentionalClose flag that DaemonWsClient manages.
  close = vi.fn(() => {
    this.readyState = FakeWebSocket.CLOSED;
  });

  constructor(public readonly url: string) {
    FakeWebSocket.instances.push(this);
  }

  static instances: FakeWebSocket[] = [];
  static reset() {
    FakeWebSocket.instances = [];
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export function createClient(): DaemonWsClient {
  return new DaemonWsClient(
    {
      getBaseUrl: () => 'http://127.0.0.1:31415',
      getToken: () => null,
      createSocket: (url) => new FakeWebSocket(url),
    },
    {
      subscribeTarget: () => () => {},
      isSeededTarget: () => true,
      schedule(callback, delayMs) {
        const timer = setTimeout(callback, delayMs);
        return () => clearTimeout(timer);
      },
      warn: () => {},
    },
  );
}

export function lastSocket(): FakeWebSocket {
  const s = FakeWebSocket.instances[FakeWebSocket.instances.length - 1];
  if (!s) throw new Error('No FakeWebSocket instance created yet');
  return s;
}

export function openSocket(socket: FakeWebSocket): void {
  socket.readyState = FakeWebSocket.OPEN;
  socket.onopen?.();
}
