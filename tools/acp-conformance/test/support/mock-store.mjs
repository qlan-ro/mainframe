// Session state for the self-test mock agent: what a conformant ACP v2 agent
// keeps across connections. Turns finish on a timer, like a slow model.

export const REPLY = 'Mock agent fixture reply.';

export class RpcError extends Error {
  constructor(code, message, data) {
    super(message);
    this.code = code;
    this.data = data;
  }
}

export function fail(code, message, data) {
  throw new RpcError(code, message, data);
}
export const COMMANDS = [
  { type: 'command', name: 'fixture-check', description: 'Check the fixture' },
  { type: 'command', name: 'fixture-check-all', description: 'Check every fixture' },
];

export function configOptions(config) {
  return [
    {
      configId: 'model',
      name: 'Model',
      category: 'model',
      type: 'select',
      currentValue: config.model,
      options: [
        { value: 'fixture-small', name: 'Fixture Small' },
        { value: 'fixture-large', name: 'Fixture Large' },
      ],
    },
    { configId: 'fast', name: 'Fast', category: 'speed', type: 'boolean', currentValue: config.fast },
  ];
}

export class MockStore {
  constructor({ turnMs = 150, reply = REPLY } = {}) {
    this.turnMs = turnMs;
    this.reply = reply;
    this.sessions = new Map();
    this.projects = new Set();
    this.counter = 0;
  }

  id(prefix) {
    this.counter += 1;
    return `${prefix}_${this.counter}`;
  }

  create(cwd) {
    const session = {
      id: this.id('sess_mock'),
      cwd,
      title: null,
      updatedAt: new Date(Date.UTC(2026, 11, 13, 0, 0, this.counter)).toISOString(),
      deleted: false,
      history: [],
      keys: new Map(),
      config: { model: 'fixture-small', fast: false },
      state: 'idle',
      held: [],
      timer: null,
      viewers: new Set(),
    };
    this.sessions.set(session.id, session);
    return session;
  }

  live(id) {
    const session = this.sessions.get(id);
    return session && !session.deleted ? session : undefined;
  }

  listed(cwd) {
    return [...this.sessions.values()]
      .filter((s) => !s.deleted && (cwd === undefined || s.cwd === cwd))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  broadcast(session, update) {
    for (const viewer of session.viewers) viewer.notify(session.id, update);
  }

  /** Inserts a user message, records its key, reports it and starts work if idle. */
  insert(session, prompt, key, respond) {
    const messageId = this.id('msg_user');
    if (key !== undefined && key !== null) session.keys.set(key, messageId);
    const update = { sessionUpdate: 'user_message', messageId, content: prompt };
    session.history.push(update);
    this.broadcast(session, update);
    respond({ messageId });
    this.startTurn(session);
  }

  startTurn(session) {
    session.state = 'running';
    this.broadcast(session, { sessionUpdate: 'state_update', state: 'running' });
    session.timer = setTimeout(() => this.finishTurn(session), this.turnMs);
  }

  finishTurn(session) {
    session.timer = null;
    const reply = {
      sessionUpdate: 'agent_message',
      messageId: this.id('msg_agent'),
      content: [{ type: 'text', text: this.reply }],
    };
    session.history.push(reply);
    this.broadcast(session, reply);
    const next = session.held.shift();
    if (next) {
      this.insertHeld(session, next);
      return;
    }
    session.state = 'idle';
    this.broadcast(session, { sessionUpdate: 'state_update', state: 'idle', stopReason: 'end_turn' });
  }

  insertHeld(session, held) {
    const messageId = this.id('msg_user');
    if (held.key) session.keys.set(held.key, messageId);
    const update = { sessionUpdate: 'user_message', messageId, content: held.prompt };
    session.history.push(update);
    this.broadcast(session, update);
    held.respond({ messageId });
    session.timer = setTimeout(() => this.finishTurn(session), this.turnMs);
  }

  /** Stops foreground work and drops held prompts; returns whether work was running. */
  cancel(session) {
    for (const held of session.held.splice(0)) held.fail(-32800, 'Request cancelled');
    if (session.state !== 'running') return false;
    clearTimeout(session.timer);
    session.timer = null;
    session.state = 'idle';
    this.broadcast(session, { sessionUpdate: 'state_update', state: 'idle', stopReason: 'cancelled' });
    return true;
  }
}
