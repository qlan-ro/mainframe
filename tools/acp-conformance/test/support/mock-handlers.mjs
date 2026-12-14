// `session/*` handlers of the self-test mock agent.

import { Buffer } from 'node:buffer';
import { configOptions, fail } from './mock-store.mjs';

const PAGE_SIZE = 2;
const BASELINE_BLOCKS = new Set(['text', 'resource_link']);
const absolute = (path) => typeof path === 'string' && path.startsWith('/');

function requireCwd(cwd) {
  if (!absolute(cwd)) fail(-32602, 'cwd must be an absolute path');
}

function cursorOf(offset) {
  return Buffer.from(`page:${offset}`).toString('base64url');
}

function offsetOf(cursor) {
  if (cursor === undefined || cursor === null) return 0;
  const match = /^page:(\d+)$/.exec(Buffer.from(String(cursor), 'base64url').toString('utf8'));
  if (!match) fail(-32602, 'Invalid cursor');
  return Number(match[1]);
}

function validatePrompt({ prompt, idempotencyKey: key }) {
  if (!Array.isArray(prompt) || prompt.length === 0) fail(-32602, 'prompt must be a non-empty array');
  if (prompt.some((block) => !BASELINE_BLOCKS.has(block?.type))) fail(-32602, 'Unsupported content block');
  if (key !== undefined && key !== null && (typeof key !== 'string' || key.length < 1 || key.length > 255)) {
    fail(-32602, 'idempotencyKey must be 1 to 255 characters');
  }
}

/** History in order, each child announced before its first entry; then each child's marker, then the root's. */
function replay(conn, session) {
  const send = (sessionId, update) => conn.send({ method: 'session/update', params: { sessionId, update } });
  const children = [];
  for (const { sessionId, update } of session.history) {
    if (sessionId !== session.id && !children.includes(sessionId)) {
      children.push(sessionId);
      send(session.id, { sessionUpdate: 'subagent_update', sessionId });
    }
    send(sessionId, update);
  }
  if (!conn.defects.has('child-replay-without-marker'))
    children.forEach((child) => send(child, { sessionUpdate: 'replay_complete' }));
  send(session.id, { sessionUpdate: 'replay_complete' });
}

function resume(conn, params, respond) {
  const session = conn.store.live(params.sessionId);
  if (!session) fail(-32002, 'Resource not found', { sessionId: params.sessionId });
  requireCwd(params.cwd);
  const { replayFrom } = params;
  const wantsReplay = replayFrom !== undefined && replayFrom !== null;
  if (wantsReplay && (typeof replayFrom !== 'object' || replayFrom.type !== 'start'))
    fail(-32602, 'Unsupported replayFrom');
  if (conn.defects.has('reply-before-replay')) respond(conn.setup(session));
  if (wantsReplay) replay(conn, session);
  conn.send({
    method: 'session/update',
    params: { sessionId: session.id, update: { sessionUpdate: 'state_update', state: session.state } },
  });
  conn.activate(session);
  if (!conn.defects.has('reply-before-replay')) respond(conn.setup(session));
}

function prompt(conn, params, respond, reject) {
  const session = conn.active.has(params.sessionId) ? conn.store.live(params.sessionId) : undefined;
  if (!session) fail(-32002, 'Resource not found', { sessionId: params.sessionId });
  validatePrompt(params);
  const key = params.idempotencyKey ?? undefined;
  const send = conn.defects.has('prompt-without-message-id') ? () => respond({}) : respond;
  if (key && session.keys.has(key)) return respond({ messageId: session.keys.get(key) });
  if (session.state === 'running')
    return void session.held.push({ prompt: params.prompt, key, respond: send, fail: reject });
  return conn.store.insert(session, params.prompt, key, send);
}

function close(conn, { sessionId }, respond) {
  const session = conn.store.live(sessionId);
  if (session && conn.active.has(sessionId)) {
    conn.store.cancel(session);
    conn.deactivate(session);
  }
  respond({});
}

function setTitle(conn, { sessionId, title }, respond) {
  const session = conn.store.live(sessionId);
  if (!session) fail(-32002, 'Resource not found', { sessionId });
  const normalized = String(title ?? '')
    .trim()
    .replace(/\s+/g, ' ');
  if (!normalized) fail(-32602, 'Title is empty');
  session.title = normalized;
  conn.store.broadcast(session, { sessionUpdate: 'session_info_update', title: normalized });
  respond({ title: normalized });
}

function remove(conn, { sessionId }, respond) {
  const session = conn.store.live(sessionId);
  if (session) {
    conn.store.cancel(session);
    for (const viewer of [...session.viewers]) viewer.deactivate(session);
    session.deleted = true;
  }
  respond({});
}

function setConfig(conn, { sessionId, configId, type, value }, respond) {
  const session = conn.active.has(sessionId) ? conn.store.live(sessionId) : undefined;
  if (!session) fail(-32002, 'Resource not found', { sessionId });
  const option = configOptions(session.config).find((o) => o.configId === configId);
  if (!option) fail(-32602, 'Unknown configId');
  if (option.type === 'select' && (type !== 'id' || !option.options.some((o) => o.value === value)))
    fail(-32602, 'Invalid value');
  if (option.type === 'boolean' && (type !== 'boolean' || typeof value !== 'boolean')) fail(-32602, 'Invalid value');
  session.config[configId] = value;
  respond({ configOptions: configOptions(session.config) });
}

export function sessionHandlers(conn) {
  return {
    'session/new': ({ cwd }, respond) => {
      requireCwd(cwd);
      if (!conn.store.projects.has(cwd) && !conn.defects.has('any-cwd'))
        fail(-32602, 'No project is registered at cwd');
      const session = conn.store.create(cwd);
      conn.activate(session);
      respond({ sessionId: session.id, ...conn.setup(session) });
    },
    'session/list': ({ cwd, cursor }, respond) => {
      if (cwd !== undefined) requireCwd(cwd);
      const all = conn.store.listed(cwd);
      const offset = offsetOf(cursor);
      const page = all.slice(offset, offset + PAGE_SIZE).map((s) => ({
        sessionId: s.id,
        cwd: s.cwd,
        updatedAt: s.updatedAt,
        ...(s.title ? { title: s.title } : {}),
      }));
      respond({
        sessions: page,
        ...(offset + PAGE_SIZE < all.length ? { nextCursor: cursorOf(offset + PAGE_SIZE) } : {}),
      });
    },
    'session/resume': (params, respond) => resume(conn, params, respond),
    'session/prompt': (params, respond, reject) => prompt(conn, params, respond, reject),
    'session/close': (params, respond) => close(conn, params, respond),
    'session/set_title': (params, respond) => setTitle(conn, params, respond),
    'session/delete': (params, respond) => remove(conn, params, respond),
    'session/set_config_option': (params, respond) => setConfig(conn, params, respond),
  };
}
