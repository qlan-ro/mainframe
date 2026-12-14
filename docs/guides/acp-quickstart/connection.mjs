// JSON-RPC 2.0 over one WebSocket, as ACP frames it. Node 24's global WebSocket, no dependencies.

const REQUEST_TIMEOUT_MS = 120_000;

export class RpcError extends Error {
  constructor({ code, message }) {
    super(`${code} ${message}`);
    this.code = code;
  }
}

/** JSON-RPC 2.0 over one WebSocket: our requests, the agent's requests and notifications. */
export class Connection {
  #ws;
  #nextId = 1;
  #pending = new Map();
  onUpdate = () => {};
  onRequest = async () => {
    throw new RpcError({ code: -32601, message: 'Method not found' });
  };
  onCancelRequest = () => {};

  static open(url) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      ws.onopen = () => resolve(new Connection(ws));
      ws.onerror = () => reject(new Error('Could not connect: check the URL, the profile and the token'));
    });
  }

  constructor(ws) {
    this.#ws = ws;
    ws.onerror = null;
    ws.onmessage = ({ data }) => typeof data === 'string' && this.#receive(data);
    /** Resolves when the socket closes, from either side. */
    this.closed = new Promise((resolve) => {
      ws.onclose = () => {
        this.#pending.forEach(({ reject }) => reject(new Error('Connection closed')));
        resolve();
      };
    });
  }

  /** `timeoutMs` 0 waits as long as it takes: a held prompt is answered only when it is inserted. */
  request(method, params, timeoutMs = REQUEST_TIMEOUT_MS) {
    const id = this.#nextId++;
    return new Promise((resolve, reject) => {
      const timer =
        timeoutMs > 0 &&
        setTimeout(() => {
          this.#pending.delete(id);
          this.notify('$/cancel_request', { requestId: id });
          reject(new Error(`${method} timed out`));
        }, timeoutMs);
      const settle = (fn) => (value) => (clearTimeout(timer), this.#pending.delete(id), fn(value));
      this.#pending.set(id, { resolve: settle(resolve), reject: settle(reject) });
      this.#send({ id, method, params });
    });
  }

  notify(method, params) {
    this.#send({ method, params });
  }

  /** Starts the closing handshake and waits up to a second for it. */
  close() {
    this.#ws.close();
    return Promise.race([this.closed, new Promise((resolve) => setTimeout(resolve, 1000))]);
  }

  #send(message) {
    this.#ws.send(JSON.stringify({ jsonrpc: '2.0', ...message }));
  }

  #receive(text) {
    let frame;
    try {
      frame = JSON.parse(text);
    } catch {
      return;
    }
    if ('method' in frame && 'id' in frame) return this.#answer(frame);
    if (frame.method === 'session/update') return this.onUpdate(frame.params);
    if (frame.method === '$/cancel_request') return this.onCancelRequest(frame.params?.requestId);
    if ('method' in frame) return;
    const waiter = this.#pending.get(frame.id);
    if (frame.error) waiter?.reject(new RpcError(frame.error));
    else waiter?.resolve(frame.result);
  }

  async #answer({ id, method, params }) {
    try {
      this.#send({ id, result: await this.onRequest(method, params, id) });
    } catch (error) {
      this.#send({ id, error: { code: error.code ?? -32603, message: error.message } });
    }
  }
}
