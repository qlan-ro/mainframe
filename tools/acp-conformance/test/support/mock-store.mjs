// Session state for the self-test mock agent: what a conformant ACP v2 agent
// keeps across connections. Standard turns finish on a timer, like a slow
// model; a fixture group's `flow` runs its own turn instead.

import { MockGates } from './mock-gates.mjs';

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

const HISTORY = new Set(['user_message', 'agent_message', 'tool_call_update', 'session_message']);

export class MockStore {
  constructor({ turnMs = 150, reply = REPLY, flow, defects = new Set() } = {}) {
    this.turnMs = turnMs;
    this.replyText = reply;
    this.flow = flow;
    this.defects = defects;
    this.gates = new MockGates(defects);
    this.sessions = new Map();
    this.children = new Map();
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

  /** Sends `update` to every viewer of `session`, as an update of `as` (the session itself or one of its children). */
  broadcast(session, update, as = session.id) {
    for (const viewer of session.viewers) {
      if (viewer.active.has(session.id)) viewer.send({ method: 'session/update', params: { sessionId: as, update } });
    }
  }

  /** Broadcasts `update` and keeps it in the replayable history when it is transcript content. */
  emit(session, update, as = session.id) {
    if (HISTORY.has(update.sessionUpdate)) session.history.push({ sessionId: as, update });
    this.broadcast(session, update, as);
  }

  setState(session, state) {
    session.state = state;
    this.broadcast(session, { sessionUpdate: 'state_update', state });
  }

  /** Announces or patches child `childId` on its parent, mirroring a reported state on the child. */
  announce(session, childId, fields) {
    this.children.set(childId, session.id);
    this.broadcast(session, { sessionUpdate: 'subagent_update', sessionId: childId, ...fields });
    if (fields.state) this.broadcast(session, { sessionUpdate: 'state_update', ...fields.state }, childId);
  }

  reply(session) {
    const content = [{ type: 'text', text: this.replyText }];
    this.emit(session, { sessionUpdate: 'agent_message', messageId: this.id('msg_agent'), content });
  }

  endTurn(session, stopReason) {
    session.flowActive = false;
    session.state = 'idle';
    this.broadcast(session, { sessionUpdate: 'state_update', state: 'idle', stopReason });
  }

  /** Inserts a user message, records its key, reports it and starts work if idle. */
  insert(session, prompt, key, respond) {
    const messageId = this.id('msg_user');
    if (key !== undefined && key !== null) session.keys.set(key, messageId);
    this.emit(session, { sessionUpdate: 'user_message', messageId, content: prompt });
    respond({ messageId });
    this.startTurn(session);
  }

  startTurn(session) {
    this.setState(session, 'running');
    if (!this.flow) {
      session.timer = setTimeout(() => this.finishTurn(session), this.turnMs);
      return;
    }
    session.flowActive = true;
    this.flow(this, session);
  }

  finishTurn(session) {
    session.timer = null;
    this.reply(session);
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
    this.emit(session, { sessionUpdate: 'user_message', messageId, content: held.prompt });
    held.respond({ messageId });
    session.timer = setTimeout(() => this.finishTurn(session), this.turnMs);
  }

  /** Stops foreground work and drops held prompts; returns whether work was running. */
  cancel(session) {
    for (const held of session.held.splice(0)) held.fail(-32800, 'Request cancelled');
    if (session.flowActive) {
      this.gates.withdraw(session);
      return true;
    }
    if (session.state !== 'running') return false;
    clearTimeout(session.timer);
    session.timer = null;
    session.state = 'idle';
    this.broadcast(session, { sessionUpdate: 'state_update', state: 'idle', stopReason: 'cancelled' });
    return true;
  }
}
