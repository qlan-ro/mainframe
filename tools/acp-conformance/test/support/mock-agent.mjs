// A small ACP v2 agent that follows the pinned spec for every operation the
// smoke scenarios exercise. `defects` switches individual rules off so the
// self-tests can prove the driver notices.

import { COMMANDS, configOptions, fail, RpcError } from './mock-store.mjs';
import { sessionHandlers } from './mock-handlers.mjs';

export const DEFECTS = [
  'prompt-without-message-id',
  'reply-before-replay',
  'no-session-new',
  'unnegotiated-heartbeat',
  'pre-init-wrong-code',
  'idle-without-cancelled',
  'any-cwd',
  'gate-kept-elsewhere',
  'cancel-keeps-gates',
  'late-answer-resumes',
  'form-to-plain-client',
  'plan-settles-on-presentation',
  'plan-kept',
  'child-before-announce',
  'child-replay-without-marker',
  'child-accepts-requests',
];

export class MockConnection {
  constructor(conn, store, defects = new Set()) {
    this.conn = conn;
    this.store = store;
    this.defects = defects;
    this.initialized = false;
    this.otherRequestSeen = false;
    this.forms = false;
    this.active = new Set();
    this.handlers = sessionHandlers(this);
    conn.onMessage((text) => this.receive(text));
    conn.onClose(() => {
      this.active.forEach((id) => this.store.live(id)?.viewers.delete(this));
      this.store.gates.forget(this);
    });
  }

  send(message) {
    this.conn.send(JSON.stringify({ jsonrpc: '2.0', ...message }));
  }

  activate(session) {
    this.active.add(session.id);
    session.viewers.add(this);
  }

  deactivate(session) {
    this.active.delete(session.id);
    session.viewers.delete(this);
  }

  setup(session) {
    return { configOptions: configOptions(session.config), availableCommands: COMMANDS };
  }

  receive(text) {
    let message;
    try {
      message = JSON.parse(text);
    } catch {
      return this.send({ id: null, error: { code: -32700, message: 'Parse error' } });
    }
    if (Array.isArray(message)) return this.send({ id: null, error: { code: -32600, message: 'Invalid request' } });
    if (!('id' in message)) return this.handleNotification(message);
    if (!('method' in message)) return this.store.gates.answer(this, message.id, message.result);
    return this.handleRequest(message);
  }

  handleNotification({ method, params }) {
    if (!this.initialized) return;
    if (method === 'session/cancel' && this.active.has(params?.sessionId)) {
      const session = this.store.live(params.sessionId);
      if (session && this.defects.has('idle-without-cancelled')) {
        session.held.splice(0);
        clearTimeout(session.timer);
        session.state = 'idle';
        this.store.broadcast(session, { sessionUpdate: 'state_update', state: 'idle', stopReason: 'end_turn' });
      } else if (session) this.store.cancel(session);
    }
  }

  handleRequest({ id, method, params = {} }) {
    const respond = (result) => this.send({ id, result });
    const reject = (code, message, data) => this.send({ id, error: { code, message, ...(data ? { data } : {}) } });
    try {
      if (method === 'initialize') return this.initialize(params, respond);
      if (!this.initialized) {
        return this.defects.has('pre-init-wrong-code')
          ? reject(-32002, 'initialize required')
          : reject(-32600, 'Not initialized');
      }
      this.otherRequestSeen = true;
      if (this.store.children.has(params.sessionId) && !this.defects.has('child-accepts-requests')) {
        return reject(-32602, 'A child session accepts no client requests');
      }
      const handler = this.handlers[method];
      if (!handler || (method === 'session/new' && this.defects.has('no-session-new'))) {
        return reject(-32601, 'Method not found');
      }
      return handler(params, respond, reject);
    } catch (error) {
      if (error instanceof RpcError) return reject(error.code, error.message, error.data);
      return reject(-32603, error.message);
    }
  }

  initialize(params, respond) {
    if (this.otherRequestSeen) fail(-32600, 'initialize after another request');
    const version = params.protocolVersion;
    if (!Number.isInteger(version) || version < 0 || version > 65535) fail(-32602, 'Invalid protocolVersion');
    if (version < 2) fail(-32022, 'Unsupported protocol version', { requested: version, supported: [2] });
    this.initialized = true;
    this.forms = Boolean(params.capabilities?.elicitation?.form);
    respond({
      protocolVersion: 2,
      capabilities: { session: { title: {}, delete: {} } },
      info: { name: 'acp-conformance-mock-agent', version: '0.0.0' },
    });
    if (this.defects.has('unnegotiated-heartbeat')) this.send({ method: '_mainframe.dev/heartbeat', params: {} });
  }
}
