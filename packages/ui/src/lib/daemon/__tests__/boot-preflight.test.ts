// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { consumeBootFetch, consumeBootSocket, getBootDaemonPort, isBootHealthReady } from '../boot-preflight';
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
  Reflect.deleteProperty(window, '__TAURI_INTERNALS__');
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
      postInitBuffer: [],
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
    expect(ws.sent).toEqual([]);

    ws.onmessage?.({ data: turnRows });
    sock.send(resumeReq);
    await Promise.resolve();
    expect(ws.sent).toEqual([resumeReq]);
    expect(received).toEqual([initReply, turnRows]);
  });

  it.each(['desktop', 'browser', 'controller-first'])(
    'warms %s without a preview fetch, unbounded list or speculative resume',
    async (host) => {
      const native = host === 'desktop' ? { invoke: () => new Promise(() => {}) } : undefined;
      const requests: string[] = [];
      const sockets = new Map<string, FakeWs>();
      window.__MAINFRAME_BOOT_PORT__ = 41723;
      if (native) Object.defineProperty(window, '__TAURI_INTERNALS__', { value: native, configurable: true });
      runInNewContext(readFileSync('public/boot-preflight.js', 'utf8'), {
        window,
        localStorage: { getItem: () => JSON.stringify({ state: { lastSessionId: 'old' } }) },
        WebSocket: class extends FakeWs {
          constructor(url: string) {
            super();
            sockets.set(url, this);
          }
        },
        fetch: async (url: string) => {
          requests.push(new URL(url).pathname);
          return Response.json({ data: { adapterId: 'codex', worktreePath: '/project' } });
        },
      });
      const url = 'ws://127.0.0.1:41723/acp/codex';
      if (host === 'controller-first') {
        expect(consumeBootSocket(url)).toBeNull();
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(sockets.has(url)).toBe(false);
        return;
      }
      await vi.waitFor(() => expect(sockets.has(url)).toBe(true));
      const ws = sockets.get(url)!;
      ws.onopen?.();
      const init = ws.sent[0]!;
      expect(JSON.parse(init).method).toBe('initialize');
      ws.onmessage?.({ data: JSON.stringify({ id: 1, result: {} }) });
      const sock = consumeBootSocket(url)!;
      sock.send(init);
      await Promise.resolve();
      const resume = JSON.stringify({ id: 2, method: 'session/resume', params: { sessionId: 'selected' } });
      sock.send(resume);
      expect(requests).not.toContain('/api/chats/old/boot-tail');
      expect.soft(requests).not.toContain('/api/chats');
      expect(ws.sent).toEqual([init, resume]);
      expect(ws.closed).toBe(false);
    },
  );
});
