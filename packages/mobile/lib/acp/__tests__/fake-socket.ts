/**
 * Shared test double for the injected ACP transport. Not a `*.test.ts`, so
 * vitest's include glob never collects it as a suite.
 */
import type { AcpSocketLike } from '../rpc-connection';

export class FakeSocket implements AcpSocketLike {
  static instances: FakeSocket[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: ((ev?: { message?: string }) => void) | null = null;
  readonly url: string;
  readonly sent: Record<string, unknown>[] = [];
  closed = false;

  constructor(url = 'ws://test/acp/claude') {
    this.url = url;
    FakeSocket.instances.push(this);
  }

  send(data: string): void {
    this.sent.push(JSON.parse(data) as Record<string, unknown>);
  }

  /** Mirrors a real socket: `close()` is a request; `onclose` arrives later (see `serverClose`). */
  close(): void {
    this.closed = true;
  }

  open(): void {
    this.onopen?.();
  }

  receive(frame: unknown): void {
    this.onmessage?.({ data: JSON.stringify(frame) });
  }

  receiveRaw(data: string): void {
    this.onmessage?.({ data });
  }

  fail(message?: string): void {
    this.onerror?.(message === undefined ? undefined : { message });
  }

  serverClose(): void {
    this.closed = true;
    this.onclose?.();
  }

  /** The id of the nth outbound request frame, for building its reply. */
  sentId(index: number): unknown {
    return this.sent[index]?.id;
  }
}

export function resetFakeSockets(): void {
  FakeSocket.instances = [];
}

export function initializeResult(overrides: Record<string, unknown> = {}) {
  return {
    protocolVersion: 2,
    info: { name: 'mainframe-daemon', version: '2.2.0' },
    capabilities: { session: {} },
    _meta: {
      '_mainframe.dev': {
        richPermissionAnswers: true,
        queuedPrompts: true,
        retryMarkers: true,
        heartbeatIntervalMs: 15_000,
      },
    },
    ...overrides,
  };
}

/** Fake timers only intercept macrotasks — awaited microtasks need an explicit flush. */
export async function flush(times = 5): Promise<void> {
  for (let i = 0; i < times; i += 1) await Promise.resolve();
}
