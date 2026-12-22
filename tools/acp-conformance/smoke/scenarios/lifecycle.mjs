import { check, expectEqual, expectError, expectResult, expectSuccessOrNotFound } from '../expect.mjs';
import { listAll } from './sessions.mjs';
import { messages, ofType } from './transcript.mjs';
import { QUIET_MS, startTurn, stateIndex } from './turns.mjs';

async function close(ctx) {
  const { peer } = await ctx.connect('close');
  const { sessionId } = await ctx.newSession(peer);
  const turn = await startTurn(ctx, peer, sessionId, 'ACP conformance: work to stop by closing');
  const held = ctx.prompt(peer, sessionId, 'ACP conformance: prompt pending at close');
  const closing = peer.request('session/close', { sessionId });
  expectEqual(expectResult(await closing.response(30_000), 'session/close succeeds'), {}, 'close returns {}');
  const closedAt = peer.responseIndex(closing.id);
  const idleAt = stateIndex(peer, sessionId, turn.runningIndex, 'idle', 'cancelled');
  check(idleAt !== undefined && idleAt < closedAt, 'Closing running work sends idle(cancelled) before the response');
  const heldResponse = await held.response(30_000);
  if ('error' in heldResponse) {
    expectError(heldResponse, -32800, 'A prompt that closing kept from insertion is answered -32800');
  } else {
    const inserted = messages(peer.updates(sessionId, turn.start)).get(`user:${heldResponse.result.messageId}`);
    check(inserted, 'A prompt that succeeds across close was inserted and reported');
  }
  await peer.settle(QUIET_MS);
  const late = peer.incoming(closedAt + 1).filter(({ message }) => message.params?.sessionId === sessionId);
  check(
    late.every(({ message }) => !('method' in message)),
    'No session traffic follows the close response',
  );
  const after = await peer.call('session/prompt', { sessionId, prompt: [{ type: 'text', text: 'x' }] });
  expectError(after, -32002, 'A closed session is no longer active on the connection', { sessionId });
  expectSuccessOrNotFound(await peer.call('session/close', { sessionId }), 'Closing again is harmless');
  check(
    (await listAll(peer, {}, { prerequisite: true })).some((s) => s.sessionId === sessionId),
    'A closed session stays listed and resumable',
  );
}

function requireCapability(init, name) {
  check(
    init.capabilities.session?.[name] && typeof init.capabilities.session[name] === 'object',
    `Mainframe advertises session.${name}`,
  );
}

async function title(ctx) {
  const { peer: owner, init } = await ctx.connect('title-owner');
  requireCapability(init, 'title');
  const { sessionId } = await ctx.newSession(owner);
  const mark = owner.mark;
  const { peer: other } = await ctx.connect('title-other');
  const renamed = await other.call('session/set_title', { sessionId, title: '  Fixture   rename  ' });
  const stored = expectResult(renamed, 'set_title works on a session that is not active on this connection').title;
  check(typeof stored === 'string' && stored.trim() === stored && stored.length > 0, 'The stored title is returned');
  const info = await owner.waitFor(
    (m) =>
      m.params?.sessionId === sessionId &&
      m.params.update?.sessionUpdate === 'session_info_update' &&
      'title' in m.params.update,
    { from: mark, label: 'session_info_update on the active connection' },
  );
  expectEqual(info.params.update.title, stored, 'Active connections receive the stored title');
  const listed = (await listAll(other, {}, { prerequisite: true })).find((s) => s.sessionId === sessionId);
  expectEqual(listed?.title, stored, 'session/list reports the stored title');
  const missing = 'sess_acp_conformance_missing';
  expectError(await other.call('session/set_title', { sessionId: missing, title: 'x' }), -32002, 'Unknown session', {
    sessionId: missing,
  });
  expectError(await other.call('session/set_title', { sessionId, title: '   ' }), -32602, 'A blank title is -32602');
}

async function remove(ctx) {
  const { peer: owner, init } = await ctx.connect('delete-owner');
  requireCapability(init, 'delete');
  const { sessionId } = await ctx.newSession(owner);
  const { peer: other } = await ctx.connect('delete-other');
  expectEqual(expectResult(await other.call('session/delete', { sessionId }), 'session/delete succeeds'), {}, '{}');
  const remaining = await listAll(other, {}, { prerequisite: true });
  check(!remaining.some((s) => s.sessionId === sessionId), 'A deleted session leaves session/list');
  const resumed = await other.call('session/resume', { sessionId, cwd: ctx.target.cwd });
  expectError(resumed, -32002, 'Resuming a deleted session is -32002', { sessionId });
  expectSuccessOrNotFound(await other.call('session/delete', { sessionId }), 'Deleting again succeeds silently');
  const prompt = await owner.call('session/prompt', { sessionId, prompt: [{ type: 'text', text: 'x' }] });
  expectError(prompt, -32002, 'Deleting closes the session on connections where it was active', { sessionId });
  expectEqual(ofType(messages(owner.updates(sessionId)), 'user').length, 0, 'Nothing was inserted');
}

export default [
  { id: 'session.close', spec: 'session-setup#closing-active-sessions', run: close },
  { id: 'session.title', spec: 'session-titles', run: title },
  { id: 'session.delete', spec: 'session-delete', run: remove },
];
