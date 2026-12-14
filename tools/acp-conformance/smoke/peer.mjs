// A plain ACP client endpoint over one transport. It records every frame in
// order, validates what the agent sends against the pinned schema, answers
// agent requests the way a minimal client would, and never adds `_meta`.
// With `holdRequests` it leaves permission requests, and forms when it
// advertised them, for the scenario to answer.

const HELD = ['session/request_permission', 'elicitation/create'];
const key = (id) => JSON.stringify(id);

export class AcpPeer {
  constructor(
    transport,
    protocol,
    { label = 'client', defaultTimeoutMs = 10_000, holdRequests = false, forms = false } = {},
  ) {
    this.transport = transport;
    this.protocol = protocol;
    this.label = label;
    this.defaultTimeoutMs = defaultTimeoutMs;
    this.holdRequests = holdRequests;
    this.forms = forms;
    this.held = new Map();
    this.frames = [];
    this.violations = [];
    this.nextId = 1;
    this.pending = new Map();
    this.waiters = new Set();
    this.closed = false;
    transport.onMessage((frame) => this.#receive(frame));
    transport.onClose(() => {
      this.closed = true;
      this.#wake();
    });
  }

  /** Sends a request; resolves with the response message, error responses included. */
  call(method, params, { timeoutMs = this.defaultTimeoutMs } = {}) {
    return this.request(method, params).response(timeoutMs);
  }

  /** Sends a request and returns its id plus a way to await the response later. */
  request(method, params) {
    const id = this.nextId++;
    const message = { jsonrpc: '2.0', id, method, ...(params === undefined ? {} : { params }) };
    this.pending.set(id, method);
    this.#send(message);
    const index = this.frames.length - 1;
    return {
      id,
      index,
      response: (timeoutMs = this.defaultTimeoutMs) =>
        this.waitFor((m) => m.id === id && !('method' in m), { timeoutMs, label: `response to ${method} #${id}` }),
    };
  }

  notify(method, params) {
    this.#send({ jsonrpc: '2.0', method, ...(params === undefined ? {} : { params }) });
  }

  /** Sends text exactly as given, for malformed-input checks. */
  sendRaw(text) {
    this.frames.push({ dir: 'out', raw: text });
    this.transport.send(text);
  }

  /** Frames the agent sent, from `fromIndex` on. */
  incoming(fromIndex = 0) {
    return this.frames.slice(fromIndex).filter((frame) => frame.dir === 'in' && frame.message);
  }

  /** `session/update` params for one session, from `fromIndex` on. */
  updates(sessionId, fromIndex = 0) {
    return this.incoming(fromIndex)
      .filter(({ message }) => message.method === 'session/update' && message.params?.sessionId === sessionId)
      .map(({ message, index }) => ({ ...message.params.update, index }));
  }

  /** Frame index of the response to request `id`, or Infinity while it has not arrived. */
  responseIndex(id) {
    return this.incoming().find(({ message }) => message.id === id && !('method' in message))?.index ?? Infinity;
  }

  get mark() {
    return this.frames.length;
  }

  /** Resolves with the first agent message from `from` on that satisfies `predicate`. */
  waitFor(predicate, { timeoutMs = this.defaultTimeoutMs, label = 'a matching frame', from = 0 } = {}) {
    const found = this.incoming(from).find(({ message }) => predicate(message));
    if (found) return Promise.resolve(found.message);
    return new Promise((resolve, reject) => {
      const waiter = { predicate, from, resolve, reject, label };
      waiter.timer = setTimeout(() => {
        this.waiters.delete(waiter);
        reject(new Error(`${this.label}: timed out after ${timeoutMs} ms waiting for ${label}\n${this.tail()}`));
      }, timeoutMs);
      this.waiters.add(waiter);
    });
  }

  /** Answers a held agent request once; the result must match the pinned schema for that method. */
  respond(id, result) {
    const request = this.held.get(key(id));
    if (!request) throw new Error(`${this.label}: no held agent request ${key(id)} to answer`);
    const shape = this.protocol.shape('client', request.method, 'result');
    const problems = shape ? this.protocol.check(shape, result) : [];
    if (problems.length)
      throw new Error(`${this.label}: harness answer is not a valid ${shape}: ${problems.join('; ')}`);
    this.held.delete(key(id));
    this.#send({ jsonrpc: '2.0', id, result });
  }

  /** Waits `ms` and returns the agent messages that arrived meanwhile. */
  async settle(ms) {
    const start = this.mark;
    await new Promise((resolve) => setTimeout(resolve, ms));
    return this.incoming(start).map(({ message }) => message);
  }

  /** The last frames, one per line, for failure messages. */
  tail(count = 12) {
    const lines = this.frames.slice(-count).map((frame) => {
      const body = frame.raw ?? (frame.binary ? '<binary frame>' : JSON.stringify(frame.message));
      return `  ${frame.dir === 'in' ? '<-' : '->'} ${body.length > 300 ? `${body.slice(0, 300)}…` : body}`;
    });
    return `last frames on ${this.label}:\n${lines.join('\n')}`;
  }

  close() {
    this.transport.close();
  }

  #send(message) {
    this.frames.push({ dir: 'out', message, index: this.frames.length });
    this.transport.send(JSON.stringify(message));
  }

  #receive(frame) {
    const index = this.frames.length;
    if (frame.binary) {
      this.frames.push({ dir: 'in', binary: true, index });
      this.violations.push('agent sent a binary WebSocket frame; ACP messages are UTF-8 JSON text');
      return;
    }
    let message;
    try {
      message = JSON.parse(frame.text);
    } catch {
      this.frames.push({ dir: 'in', raw: frame.text, index });
      this.violations.push('agent sent a frame that is not valid JSON');
      return;
    }
    this.frames.push({ dir: 'in', message, index });
    this.#validate(message);
    if (message && 'method' in message && 'id' in message) this.#answerAgentRequest(message);
    this.#wake();
  }

  #validate(message) {
    const answered = message && !('method' in message) ? this.pending.get(message.id) : undefined;
    if (message && !('method' in message)) {
      if (message.id !== null && !this.pending.has(message.id)) {
        this.violations.push(`response for unknown or already answered id ${JSON.stringify(message.id)}`);
      }
      this.pending.delete(message.id);
    }
    for (const problem of this.protocol.checkAgentFrame(message, answered)) {
      this.violations.push(`${problem} — frame: ${JSON.stringify(message).slice(0, 240)}`);
    }
  }

  /** A minimal client: dismisses permission prompts and refuses everything else it never advertised. */
  #answerAgentRequest(message) {
    const supported = message.method !== 'elicitation/create' || this.forms;
    if (this.holdRequests && HELD.includes(message.method) && supported) {
      if (this.held.has(key(message.id)))
        this.violations.push(`agent reused request id ${key(message.id)} while that request was still outstanding`);
      this.held.set(key(message.id), message);
      return;
    }
    if (message.method === 'session/request_permission') {
      this.#send({ jsonrpc: '2.0', id: message.id, result: { outcome: { outcome: 'cancelled' } } });
      return;
    }
    this.#send({ jsonrpc: '2.0', id: message.id, error: { code: -32601, message: 'Method not found' } });
  }

  #wake() {
    for (const waiter of [...this.waiters]) {
      const found = this.incoming(waiter.from).find(({ message }) => waiter.predicate(message));
      if (found || this.closed) {
        clearTimeout(waiter.timer);
        this.waiters.delete(waiter);
        if (found) waiter.resolve(found.message);
        else
          waiter.reject(
            new Error(`${this.label}: connection closed while waiting for ${waiter.label}\n${this.tail()}`),
          );
      }
    }
  }
}
