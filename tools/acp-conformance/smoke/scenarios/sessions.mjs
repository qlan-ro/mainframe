import { check, expectEqual, expectError, expectPrerequisite, expectResult } from '../expect.mjs';

const MAX_PAGES = 50;
const trim = (path) => (path.length > 1 ? path.replace(/\/+$/, '') : path);

async function sessionNew(ctx) {
  const { peer } = await ctx.connect('new');
  const start = peer.mark;
  const handle = peer.request('session/new', { cwd: ctx.target.cwd, mcpServers: [] });
  const created = expectResult(await handle.response(), 'session/new in a registered project root succeeds');
  check(typeof created.sessionId === 'string' && created.sessionId, 'session/new returns a sessionId');
  check(created.configOptions !== null && created.availableCommands !== null, 'Setup lists are never null');
  const answeredAt = peer.responseIndex(handle.id);
  const early = peer
    .updates(created.sessionId, start)
    .filter((u) => u.index < answeredAt && u.sessionUpdate === 'state_update' && u.state !== 'idle');
  check(early.length === 0, 'A new session that is not idle reports that state after the session/new response');
  const markers = peer.updates(created.sessionId, start).filter((u) => u.sessionUpdate === 'replay_complete');
  check(markers.length === 0, 'session/new never sends replay_complete');
  const second = await ctx.newSession(peer);
  check(second.sessionId !== created.sessionId, 'Each session/new returns a unique sessionId');
  expectError(
    await peer.call('session/new', { cwd: 'relative/fixture', mcpServers: [] }),
    -32602,
    'A relative cwd is rejected with -32602',
  );
}

/**
 * Every page of `session/list` for `params`, following `nextCursor` to the end.
 * `prerequisite` marks a call made only to check another method's effect.
 */
export async function listAll(peer, params = {}, { prerequisite = false } = {}) {
  const sessions = [];
  let cursor;
  const expect = prerequisite ? (r, rule) => expectPrerequisite(r, 'session/list', rule) : expectResult;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const result = expect(
      await peer.call('session/list', { ...params, ...(cursor === undefined ? {} : { cursor }) }),
      'session/list succeeds',
    );
    sessions.push(...result.sessions);
    if (result.nextCursor === undefined || result.nextCursor === null) return sessions;
    cursor = result.nextCursor;
  }
  throw new Error(`session/list did not end within ${MAX_PAGES} pages`);
}

async function sessionList(ctx) {
  const { peer } = await ctx.connect('list');
  const { sessionId } = await ctx.newSession(peer);
  const all = await listAll(peer);
  const ids = all.map((s) => s.sessionId);
  check(new Set(ids).size === ids.length, 'Pages never repeat a session');
  check(ids.includes(sessionId), 'A created session appears in session/list', () => `missing ${sessionId}`);
  check(
    all.every((s) => s.cwd?.startsWith('/')),
    'Every listed cwd is absolute',
  );
  const filtered = await listAll(peer, { cwd: ctx.target.cwd });
  check(
    filtered.some((s) => s.sessionId === sessionId),
    'The cwd filter keeps sessions in that directory',
  );
  check(
    filtered.every((s) => trim(s.cwd) === trim(ctx.target.cwd)),
    'The cwd filter returns only exact matches',
  );
  const other = expectResult(await peer.call('session/list', { cwd: ctx.target.otherCwd }), 'Filter by an empty dir');
  expectEqual(other.sessions, [], 'No matching sessions gives an empty array');
  expectError(await peer.call('session/list', { cwd: 'relative/fixture' }), -32602, 'A relative cwd filter is -32602');
  expectError(
    await peer.call('session/list', { cursor: 'acp-conformance-not-a-cursor' }),
    -32602,
    'An invalid cursor is -32602',
  );
}

/** Mainframe creates sessions only in registered projects; the spec lets an agent refuse a cwd it does not support. */
async function unregisteredCwd(ctx) {
  const cwd = ctx.target.unregisteredCwd;
  check(cwd, 'The run provides an absolute directory that is no registered project (target.unregisteredCwd)');
  const { peer } = await ctx.connect('unregistered');
  expectError(
    await peer.call('session/new', { cwd, mcpServers: [] }),
    -32602,
    'session/new in an absolute cwd that is no registered project is refused with -32602',
  );
  const listed = await listAll(peer, { cwd }, { prerequisite: true });
  expectEqual(listed, [], 'A refused session/new leaves no session at that cwd');
}

async function inactiveRejected(ctx) {
  const { peer: owner } = await ctx.connect('owner');
  const { sessionId } = await ctx.newSession(owner);
  const { peer: other } = await ctx.connect('other');
  const prompt = await other.call('session/prompt', {
    sessionId,
    prompt: [{ type: 'text', text: 'ACP conformance: this prompt must be refused' }],
  });
  expectError(prompt, -32002, 'Prompting a session not active on this connection is -32002', { sessionId });
  const missing = 'sess_acp_conformance_missing';
  expectError(
    await other.call('session/prompt', { sessionId: missing, prompt: [{ type: 'text', text: 'x' }] }),
    -32002,
    'Prompting an unknown session is -32002',
    { sessionId: missing },
  );
  const leaked = other.updates(sessionId).length;
  expectEqual(leaked, 0, 'An inactive connection receives no updates for the session');
}

export default [
  { id: 'session.new', spec: 'session-setup#creating-a-session', run: sessionNew },
  { id: 'session.unregistered-cwd', spec: 'session-setup#working-directory', run: unregisteredCwd },
  { id: 'session.list', spec: 'session-list', run: sessionList },
  { id: 'session.inactive-rejected', spec: 'error#unknown-sessions', run: inactiveRejected },
];
