/**
 * JSON-RPC 2.0 framing + request/response correlation over one ACP facade
 * WebSocket. Frame *shape* decides request vs notification vs response — a
 * request's `id` can be `null`, a notification has no `id` key at all.
 * Ported from the desktop client (`packages/ui/src/lib/daemon/acp-rpc-connection.ts`).
 */
import type { JsonRpcNotification, JsonRpcRequest, JsonRpcRequestId, JsonRpcResponse } from '@qlan-ro/mainframe-types';
import { JsonRpcNotificationSchema, JsonRpcRequestSchema, JsonRpcResponseSchema } from '@qlan-ro/mainframe-types';

export interface AcpSocketLike {
  onopen: (() => void) | null;
  onmessage: ((ev: { data: string }) => void) | null;
  onclose: (() => void) | null;
  onerror: ((ev?: { message?: string }) => void) | null;
  send(data: string): void;
  close(): void;
}

export type AcpSocketFactory = (url: string) => AcpSocketLike;

/**
 * A JSON-RPC error reply (or a synthetic one: closed connection, timeout). An `Error`, so callers that
 * log or display `message` get a readable reason; `code` and `data` ride along from the wire.
 */
export class RpcError extends Error {
  constructor(
    readonly code: number,
    message: string,
    readonly data?: unknown,
  ) {
    super(message);
    this.name = 'RpcError';
  }

  static fromWire(raw: unknown): RpcError {
    const fields = raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    const code = typeof fields.code === 'number' ? fields.code : -32603;
    const message = typeof fields.message === 'string' && fields.message ? fields.message : `rpc error ${code}`;
    return new RpcError(code, message, fields.data);
  }
}

interface PendingEntry {
  resolve: (result: unknown) => void;
  reject: (error: unknown) => void;
  onSuccess?: (result: unknown) => void;
  deadline: ReturnType<typeof setTimeout>;
}

/** A reply that never arrives must not hang `prompt()`/`resume()` forever. */
const REQUEST_DEADLINE_MS = 30_000;
const closedError = (): RpcError => new RpcError(-32000, 'connection closed');

interface ParseableSchema<T> {
  safeParse: (value: unknown) => { success: boolean; data?: T };
}

/** One `/acp/{profile}` connection's frame plumbing — no session semantics. */
export class RpcConnection {
  private socket: AcpSocketLike | null = null;
  private nextId = 1;
  private rejectOpen: ((error: Error) => void) | null = null;
  private readonly pending = new Map<string, PendingEntry>();
  private requestHandler: ((request: JsonRpcRequest) => void) | null = null;
  private notificationHandler: ((notification: JsonRpcNotification) => void) | null = null;
  private closeHandler: (() => void) | null = null;
  private errorHandler: ((message: string | undefined) => void) | null = null;

  constructor(
    private readonly url: string,
    private readonly createSocket: AcpSocketFactory,
  ) {}

  /** Opens the socket; resolves once it reports `onopen`, rejects if it never does. */
  open(): Promise<void> {
    return new Promise((resolve, reject) => {
      const socket = this.createSocket(this.url);
      this.socket = socket;
      let settledOpen = false;
      this.rejectOpen = (error) => {
        if (settledOpen) return;
        settledOpen = true;
        reject(error);
      };
      socket.onopen = () => {
        settledOpen = true;
        resolve();
      };
      socket.onmessage = (ev) => this.handleMessage(ev.data);
      socket.onerror = (ev) => {
        this.errorHandler?.(ev?.message);
        if (settledOpen) return;
        settledOpen = true;
        reject(new Error(`acp connection failed to open${ev?.message ? `: ${ev.message}` : ''}`));
      };
      socket.onclose = () => {
        this.rejectAllPending(closedError());
        if (!settledOpen) {
          settledOpen = true;
          reject(new Error('acp connection closed before opening'));
        }
        this.closeHandler?.();
      };
    });
  }

  onRequest(handler: (request: JsonRpcRequest) => void): void {
    this.requestHandler = handler;
  }

  onNotification(handler: (notification: JsonRpcNotification) => void): void {
    this.notificationHandler = handler;
  }

  onClose(handler: () => void): void {
    this.closeHandler = handler;
  }

  /** Socket-level errors (React Native reports the HTTP status of a rejected upgrade here). */
  onError(handler: (message: string | undefined) => void): void {
    this.errorHandler = handler;
  }

  /** Rejects pending requests synchronously — a real `close()` fires `onclose` a tick later. */
  close(): void {
    const socket = this.socket;
    this.socket = null;
    this.rejectOpen?.(new Error('acp connection closed before opening'));
    this.rejectOpen = null;
    if (socket) {
      socket.onopen = null;
      socket.onmessage = null;
      socket.onerror = null;
      socket.onclose = null;
      socket.close();
    }
    this.rejectAllPending(closedError());
  }

  sendRequest(
    method: string,
    params?: unknown,
    onSuccess?: (result: unknown) => void,
    onFailure?: () => void,
  ): Promise<unknown> {
    const id = this.nextId++;
    const key = String(id);
    return new Promise((resolve, reject) => {
      const deadline = setTimeout(() => {
        const entry = this.pending.get(key);
        this.pending.delete(key);
        entry?.reject(new RpcError(-32000, 'request timed out'));
      }, REQUEST_DEADLINE_MS);
      this.pending.set(key, {
        resolve,
        reject: (error) => {
          try {
            onFailure?.();
          } finally {
            reject(error);
          }
        },
        deadline,
        onSuccess,
      });
      try {
        this.write({ jsonrpc: '2.0', id, method, ...(params !== undefined ? { params } : {}) });
      } catch (error) {
        this.rejectIfRequest({ id }, error);
      }
    });
  }

  sendNotification(method: string, params?: unknown): void {
    this.write({ jsonrpc: '2.0', method, ...(params !== undefined ? { params } : {}) });
  }

  /** Reply to a daemon-initiated request (`session/request_permission`). */
  respond(id: JsonRpcRequestId | null, result: unknown): void {
    this.write({ jsonrpc: '2.0', id, result });
  }

  respondError(id: JsonRpcRequestId | null, code: number, message: string): void {
    this.write({ jsonrpc: '2.0', id, error: { code, message } });
  }

  private write(frame: unknown): void {
    if (!this.socket) {
      console.warn('[acp] dropped outbound frame — connection not open');
      this.rejectIfRequest(frame);
      return;
    }
    this.socket.send(JSON.stringify(frame));
  }

  private rejectIfRequest(frame: unknown, error: unknown = closedError()): void {
    const id = (frame as { id?: unknown }).id;
    if (id === undefined) return;
    const entry = this.pending.get(String(id));
    if (!entry) return;
    this.pending.delete(String(id));
    clearTimeout(entry.deadline);
    entry.reject(error);
  }

  private handleMessage(raw: string): void {
    let value: unknown;
    try {
      value = JSON.parse(raw);
    } catch {
      console.warn('[acp] dropped malformed frame — not JSON');
      return;
    }
    if (typeof value !== 'object' || value === null) {
      console.warn('[acp] dropped malformed frame — not an object');
      return;
    }
    const fields = value as Record<string, unknown>;
    if ('method' in fields) {
      if ('id' in fields) this.dispatch(JsonRpcRequestSchema, value, (r) => this.requestHandler?.(r));
      else this.dispatch(JsonRpcNotificationSchema, value, (n) => this.notificationHandler?.(n));
      return;
    }
    if ('result' in fields || 'error' in fields) {
      this.dispatch(JsonRpcResponseSchema, value, (r) => this.handleResponse(r));
      return;
    }
    console.warn('[acp] dropped frame with no recognizable shape');
  }

  private dispatch<T>(schema: ParseableSchema<T>, value: unknown, onOk: (parsed: T) => void): void {
    const result = schema.safeParse(value);
    if (!result.success || result.data === undefined) {
      console.warn('[acp] dropped frame failing schema validation');
      return;
    }
    onOk(result.data);
  }

  private handleResponse(response: JsonRpcResponse): void {
    if (response.id === null || response.id === undefined) return;
    const key = String(response.id);
    const entry = this.pending.get(key);
    if (!entry) return;
    this.pending.delete(key);
    clearTimeout(entry.deadline);
    // Both union members are `.loose()`, so `'error' in response` cannot narrow — read both fields.
    const { error, result } = response as { error?: unknown; result?: unknown };
    if (error !== undefined) entry.reject(RpcError.fromWire(error));
    else {
      try {
        entry.onSuccess?.(result);
        entry.resolve(result);
      } catch (error) {
        entry.reject(error);
      }
    }
  }

  private rejectAllPending(error: RpcError): void {
    for (const entry of this.pending.values()) {
      clearTimeout(entry.deadline);
      entry.reject(error);
    }
    this.pending.clear();
  }
}
