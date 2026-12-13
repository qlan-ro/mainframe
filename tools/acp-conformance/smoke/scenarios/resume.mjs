import { check, expectEqual, expectError, expectResult } from '../expect.mjs';
import { messages, ofType } from './transcript.mjs';
import { runTurn } from './turns.mjs';

const NOT_HISTORY = new Set([
  'state_update',
  'usage_update',
  'session_info_update',
  'config_option_update',
  'available_commands_update',
  'notice',
]);
const CHUNK_OPENERS = {
  user_message_chunk: 'user_message',
  agent_message_chunk: 'agent_message',
  agent_thought_chunk: 'agent_thought',
  session_message_chunk: 'session_message',
};

/** A session with one finished turn, created on its own connection. */
async function seededSession(ctx) {
  const { peer } = await ctx.connect('seed');
  const created = await ctx.newSession(peer);
  const turn = await runTurn(ctx, peer, created.sessionId, 'ACP conformance: prompt to replay');
  return { ...created, messageId: turn.messageId };
}

/** Sends `session/resume`; returns the result plus the session updates that preceded the response. */
async function resume(ctx, peer, sessionId, extra = {}) {
  const handle = peer.request('session/resume', { sessionId, cwd: ctx.target.cwd, mcpServers: [], ...extra });
  const response = await handle.response(30_000);
  const answeredAt = peer.responseIndex(handle.id);
  const before = peer.updates(sessionId, handle.index).filter((u) => u.index < answeredAt);
  return { response, before, after: () => peer.updates(sessionId, answeredAt) };
}

function checkChunkOpeners(replayed) {
  const seen = new Set();
  for (const update of replayed) {
    const opener = CHUNK_OPENERS[update.sessionUpdate];
    const key = `${opener ?? update.sessionUpdate}:${update.messageId}`;
    if (opener) {
      check(
        seen.has(key),
        'A replayed entity rebuilt from chunks starts with its update and emptied content',
        () => `${update.sessionUpdate} ${update.messageId} arrived first`,
      );
    }
    seen.add(key);
  }
}

async function replayFromStart(ctx) {
  const seeded = await seededSession(ctx);
  const { peer } = await ctx.connect('replay');
  const { response, before } = await resume(ctx, peer, seeded.sessionId, { replayFrom: { type: 'start' } });
  const result = expectResult(response, 'session/resume with replayFrom start succeeds');
  const markers = before.filter((u) => u.sessionUpdate === 'replay_complete');
  expectEqual(markers.length, 1, 'Exactly one replay_complete precedes the resume response');
  const replayed = before.filter((u) => u.index < markers[0].index);
  const live = before.filter((u) => u.index > markers[0].index);
  const stray = replayed.filter((u) => NOT_HISTORY.has(u.sessionUpdate));
  check(stray.length === 0, 'Only history is sent before replay_complete', () =>
    stray.map((u) => u.sessionUpdate).join(),
  );
  checkChunkOpeners(replayed);
  const users = ofType(messages(replayed), 'user').map((u) => u.messageId);
  check(
    users.includes(seeded.messageId),
    'Replay reuses the messageId the prompt response returned',
    () => `replayed user messages: ${users.join(', ') || 'none'}`,
  );
  check(ofType(messages(replayed), 'agent').length > 0, 'Replay includes the agent reply');
  check(
    live.some((u) => u.sessionUpdate === 'state_update'),
    'A current state_update follows replay_complete',
  );
  check(result.configOptions !== null && result.availableCommands !== null, 'Resume lists are never null');
  await runTurn(ctx, peer, seeded.sessionId, 'ACP conformance: prompt after resume');
}

async function resumeWithoutReplay(ctx) {
  const seeded = await seededSession(ctx);
  const { peer } = await ctx.connect('state-only');
  const { response, before } = await resume(ctx, peer, seeded.sessionId);
  expectResult(response, 'session/resume without replayFrom succeeds');
  const history = before.filter((u) => !NOT_HISTORY.has(u.sessionUpdate));
  check(history.length === 0, 'Resume without replayFrom replays no history', () =>
    history.map((u) => u.sessionUpdate).join(),
  );
  check(
    before.some((u) => u.sessionUpdate === 'state_update'),
    'Resume sends the current state before responding',
  );
  const snapshot = before.filter((u) => u.sessionUpdate === 'state_update').at(-1);
  expectEqual(snapshot.state, 'idle', 'The snapshot of a finished session is idle');
}

async function resumeRejections(ctx) {
  const seeded = await seededSession(ctx);
  const { peer } = await ctx.connect('resume-errors');
  const mark = peer.mark;
  const custom = await resume(ctx, peer, seeded.sessionId, { replayFrom: { type: '_com.example/fixture_cursor' } });
  expectError(custom.response, -32602, 'An unsupported replayFrom type is -32602, never a silent fallback');
  const malformed = await resume(ctx, peer, seeded.sessionId, { replayFrom: 'start' });
  expectError(malformed.response, -32602, 'A malformed replayFrom is -32602');
  const markers = peer.updates(seeded.sessionId, mark).filter((u) => u.sessionUpdate === 'replay_complete');
  expectEqual(markers.length, 0, 'A rejected cursor sends no replay_complete');
  const relative = await peer.call('session/resume', { sessionId: seeded.sessionId, cwd: 'relative/fixture' });
  expectError(relative, -32602, 'A relative cwd on resume is -32602');
  const missing = 'sess_acp_conformance_missing';
  const unknown = await peer.call('session/resume', { sessionId: missing, cwd: ctx.target.cwd });
  expectError(unknown, -32002, 'Resuming an unknown session is -32002', { sessionId: missing });
}

export default [
  { id: 'resume.replay-from-start', spec: 'session-setup#replay-complete', run: replayFromStart },
  { id: 'resume.without-replay', spec: 'session-setup#resuming-sessions', run: resumeWithoutReplay },
  { id: 'resume.rejections', spec: 'session-setup#resuming-sessions', run: resumeRejections },
];
