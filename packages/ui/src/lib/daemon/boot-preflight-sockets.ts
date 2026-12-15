import type { ClientSocket } from '@qlan-ro/mainframe-client-core';

export interface SideBandSocketRecord {
  kind: 'sideband';
  ws: WebSocket;
  opened: boolean;
  closed: boolean;
  errored: boolean;
  buffer: Array<string | ArrayBuffer>;
  adopted: boolean;
}

export interface AcpSocketRecord {
  kind: 'acp';
  ws: WebSocket;
  opened: boolean;
  closed: boolean;
  errored: boolean;
  adopted: boolean;
  initSent: boolean;
  initReq: string;
  initReply: string | null;
  resumeSent: boolean;
  resumeReq: string | null;
  postInitBuffer: Array<string | ArrayBuffer>;
  onUpdate: ((event: string) => void) | null;
}

export type PreflightSocketRecord = SideBandSocketRecord | AcpSocketRecord;

type SocketHandlers = {
  onopen: (() => void) | null;
  onmessage: ((ev: { data: string | ArrayBuffer }) => void) | null;
  onclose: (() => void) | null;
  onerror: ((ev?: { message?: string }) => void) | null;
};

function makeClientSocket(
  ws: WebSocket,
  rec: { opened: boolean; closed: boolean },
  handlers: SocketHandlers,
  send: (data: string) => void,
  onAttach?: () => void,
  onClose?: () => void,
): ClientSocket {
  return {
    get readyState() {
      return ws.readyState;
    },
    get binaryType() {
      return ws.binaryType;
    },
    set binaryType(v: string) {
      ws.binaryType = v as BinaryType;
    },
    get onopen() {
      return handlers.onopen;
    },
    set onopen(fn) {
      handlers.onopen = fn;
      if (fn && rec.opened) {
        queueMicrotask(() => {
          if (handlers.onopen === fn) fn();
          onAttach?.();
        });
      }
    },
    get onmessage() {
      return handlers.onmessage;
    },
    set onmessage(fn) {
      handlers.onmessage = fn;
      if (fn && rec.opened && onAttach) queueMicrotask(onAttach);
    },
    get onclose() {
      return handlers.onclose;
    },
    set onclose(fn) {
      handlers.onclose = fn;
      if (fn && rec.closed) queueMicrotask(() => handlers.onclose === fn && fn());
    },
    get onerror() {
      return handlers.onerror;
    },
    set onerror(fn) {
      handlers.onerror = fn;
    },
    send,
    close() {
      onClose?.();
      ws.close();
    },
  };
}

export function adaptSideBandSocket(rec: SideBandSocketRecord): ClientSocket {
  const { ws } = rec;
  const handlers: SocketHandlers = { onopen: null, onmessage: null, onclose: null, onerror: null };
  let flushed = false;

  const flush = () => {
    if (flushed || !handlers.onmessage) return;
    flushed = true;
    for (const data of rec.buffer.splice(0, rec.buffer.length)) handlers.onmessage({ data });
  };

  ws.onopen = () => {
    rec.opened = true;
    handlers.onopen?.();
    flush();
  };
  ws.onmessage = (ev) => {
    if (!flushed) flush();
    handlers.onmessage?.({ data: ev.data as string | ArrayBuffer });
  };
  ws.onclose = () => handlers.onclose?.();
  ws.onerror = () => handlers.onerror?.({});

  return makeClientSocket(ws, rec, handlers, (data) => ws.send(data), flush);
}

function parseInitReplyId(data: string | ArrayBuffer): number | null {
  if (typeof data !== 'string') return null;
  try {
    const parsed = JSON.parse(data) as { id?: unknown };
    return typeof parsed?.id === 'number' ? parsed.id : null;
  } catch {
    return null;
  }
}

export function adaptAcpSocket(rec: AcpSocketRecord): ClientSocket {
  const { ws } = rec;
  const handlers: SocketHandlers = { onopen: null, onmessage: null, onclose: null, onerror: null };
  let phase: 'wait-init' | 'wait-resume' | 'passthrough' = 'wait-init';
  const deliver = (data: string | ArrayBuffer) => handlers.onmessage?.({ data });

  const switchToPassthrough = () => {
    phase = 'passthrough';
    ws.onmessage = (ev) => deliver(ev.data as string | ArrayBuffer);
    for (const frame of rec.postInitBuffer.splice(0, rec.postInitBuffer.length)) deliver(frame);
    if (rec.closed) handlers.onclose?.();
  };

  rec.onUpdate = null;
  ws.onopen = () => {
    rec.opened = true;
    handlers.onopen?.();
  };
  ws.onerror = () => {
    rec.errored = true;
    handlers.onerror?.({});
  };
  ws.onclose = () => {
    rec.closed = true;
    handlers.onclose?.();
  };
  ws.onmessage = (ev) => {
    const data = ev.data as string | ArrayBuffer;
    if (phase === 'passthrough') return deliver(data);
    if (rec.initReply === null && parseInitReplyId(data) === 1) {
      rec.initReply = data as string;
      if (rec.resumeReq && !rec.resumeSent) {
        rec.resumeSent = true;
        ws.send(rec.resumeReq);
      }
      if (phase === 'wait-resume') deliver(data);
      return;
    }
    rec.postInitBuffer.push(data);
  };

  const handleSend = (data: string) => {
    if (phase === 'passthrough') return ws.send(data);
    if (phase === 'wait-init') {
      if (rec.initSent && data === rec.initReq) {
        phase = 'wait-resume';
        if (rec.initReply !== null) {
          const reply = rec.initReply;
          queueMicrotask(() => deliver(reply));
        }
        return;
      }
      if (!rec.initSent) {
        rec.initSent = true;
        ws.send(data);
        return switchToPassthrough();
      }
      return ws.close();
    }
    if (rec.resumeSent) {
      if (data === rec.resumeReq) queueMicrotask(switchToPassthrough);
      else ws.close();
      return;
    }
    rec.resumeReq = null;
    ws.send(data);
    switchToPassthrough();
  };

  return makeClientSocket(ws, rec, handlers, handleSend, undefined, () => {
    rec.onUpdate = null;
  });
}
