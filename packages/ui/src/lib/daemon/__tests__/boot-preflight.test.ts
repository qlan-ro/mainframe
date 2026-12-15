// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  consumeBootFetch,
  consumeBootSocket,
  consumeBootTail,
  getBootDaemonPort,
  isBootHealthReady,
} from '../boot-preflight';
import type { AcpSocketRecord, SideBandSocketRecord } from '../boot-preflight-sockets';

class FakeWs {
  readyState = 1;
  binaryType: BinaryType = 'arraybuffer';
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: string | ArrayBuffer }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  sent: string[] = [];
  closed = false;

  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.closed = true;
    this.readyState = 3;
    this.onclose?.();
  }
}

afterEach(() => {
  delete window.__MAINFRAME_BOOT_PORT__;
  delete window.__MF_BOOT_PREFLIGHT__;
});

describe('boot-preflight', () => {
  it('validates boot port and health readiness', () => {
    expect(getBootDaemonPort()).toBeNull();
    window.__MAINFRAME_BOOT_PORT__ = 41723;
    expect(getBootDaemonPort()).toBe(41723);
    window.__MF_BOOT_PREFLIGHT__ = { port: 41723, healthOk: true, fetches: {}, sockets: {} };
    expect(isBootHealthReady(41723)).toBe(true);
    expect(isBootHealthReady(31415)).toBe(false);
  });

  it('consumes matching fetches once and skips failed or headered requests', async () => {
    const okRes = new Response('ok', { status: 200 });
    window.__MF_BOOT_PREFLIGHT__ = {
      port: 31415,
      fetches: {
        'GET http://127.0.0.1:31415/health': { promise: Promise.resolve(okRes), failed: false },
        'GET http://127.0.0.1:31415/fail': {
          promise: Promise.resolve(new Response('', { status: 500 })),
          failed: true,
        },
      },
      sockets: {},
    };

    expect(consumeBootFetch('http://127.0.0.1:31415/health', { headers: { Authorization: 'Bearer x' } })).toBeNull();
    expect(await consumeBootFetch('http://127.0.0.1:31415/health')).toBe(okRes);
    expect(consumeBootFetch('http://127.0.0.1:31415/health')).toBeNull();
    expect(consumeBootFetch('http://127.0.0.1:31415/fail')).toBeNull();
  });

  it('consumes bootTail promise once', () => {
    const p = Promise.resolve(null);
    window.__MF_BOOT_PREFLIGHT__ = { port: 31415, fetches: {}, sockets: {}, bootTail: p };
    expect(consumeBootTail()).toBe(p);
    expect(consumeBootTail()).toBeNull();
  });

  it('flushes buffered sideband frames on adoption', async () => {
    const ws = new FakeWs();
    const rec: SideBandSocketRecord = {
      kind: 'sideband',
      ws: ws as unknown as WebSocket,
      opened: true,
      closed: false,
      errored: false,
      buffer: ['{"type":"connection.ready"}'],
      adopted: false,
    };
    window.__MF_BOOT_PREFLIGHT__ = {
      port: 31415,
      fetches: {},
      sockets: { 'ws://127.0.0.1:31415': rec },
    };

    const sock = consumeBootSocket('ws://127.0.0.1:31415');
    expect(sock).not.toBeNull();
    const received: Array<string | ArrayBuffer> = [];
    sock!.onmessage = (ev) => received.push(ev.data);
    await Promise.resolve();
    expect(received).toEqual(['{"type":"connection.ready"}']);
  });

  it('delivers in-flight initialize reply and resumes when ACP socket is adopted mid-handshake', async () => {
    const ws = new FakeWs();
    const initReq = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' });
    const resumeReq = JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'session/resume' });
    const initReply = JSON.stringify({ jsonrpc: '2.0', id: 1, result: { ok: true } });
    const turnRows = JSON.stringify({ jsonrpc: '2.0', method: '_mainframe.dev/turn_rows' });

    const rec: AcpSocketRecord = {
      kind: 'acp',
      ws: ws as unknown as WebSocket,
      opened: true,
      closed: false,
      errored: false,
      adopted: false,
      initSent: true,
      initReq,
      initReply: null,
      resumeSent: false,
      resumeReq,
      postInitBuffer: [],
      onUpdate: null,
    };
    window.__MF_BOOT_PREFLIGHT__ = {
      port: 31415,
      fetches: {},
      sockets: { 'ws://127.0.0.1:31415/acp/claude': rec },
    };

    const sock = consumeBootSocket('ws://127.0.0.1:31415/acp/claude')!;
    const received: Array<string | ArrayBuffer> = [];
    sock.onmessage = (ev) => received.push(ev.data);

    // Caller sends matching initialize while server reply is still in-flight (cold-start race).
    sock.send(initReq);
    ws.onmessage?.({ data: initReply });
    expect(received).toEqual([initReply]);
    expect(ws.sent).toEqual([resumeReq]);

    // Turn rows arrive before caller sends matching session/resume, then flush on passthrough.
    ws.onmessage?.({ data: turnRows });
    sock.send(resumeReq);
    await Promise.resolve();
    expect(received).toEqual([initReply, turnRows]);
  });

  it('closes adopted ACP socket if caller sends a mismatched resume request', () => {
    const ws = new FakeWs();
    const closeSpy = vi.spyOn(ws, 'close');
    const initReq = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' });
    const rec: AcpSocketRecord = {
      kind: 'acp',
      ws: ws as unknown as WebSocket,
      opened: true,
      closed: false,
      errored: false,
      adopted: false,
      initSent: true,
      initReq,
      initReply: JSON.stringify({ jsonrpc: '2.0', id: 1, result: {} }),
      resumeSent: true,
      resumeReq: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'session/resume', params: { sessionId: 'c1' } }),
      postInitBuffer: [],
      onUpdate: null,
    };
    window.__MF_BOOT_PREFLIGHT__ = {
      port: 31415,
      fetches: {},
      sockets: { 'ws://127.0.0.1:31415/acp/claude': rec },
    };

    const sock = consumeBootSocket('ws://127.0.0.1:31415/acp/claude')!;
    sock.send(initReq);
    sock.send(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'session/resume', params: { sessionId: 'other' } }));
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });
});
