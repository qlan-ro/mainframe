// The resume-order checks the facade specs share, against hand-built frame orders. Here because
// `test:tools` runs `fixtures/*.test.mjs`.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

registerHooks({
  resolve(specifier, context, next) {
    try {
      return next(specifier, context);
    } catch (error) {
      if (!specifier.startsWith('.') || !specifier.endsWith('.js')) throw error;
      return next(specifier.slice(0, -3) + '.ts', context);
    }
  },
});

const { expectReplayComplete, queueStateAfterReply } = await import('../helpers/tauri/facade-protocol-support.ts');

const SESSION = 'chat-1';
const update = (sessionUpdate, sessionId = SESSION) => ({
  jsonrpc: '2.0',
  method: 'session/update',
  params: { sessionId, update: { sessionUpdate } },
});
const reply = { jsonrpc: '2.0', id: 2, result: {} };
const queue = (refs) => ({
  jsonrpc: '2.0',
  method: '_mainframe.dev/queue_state',
  params: { sessionId: SESSION, refs },
});

const CLOSED = {
  'replay, marker, state, reply': {
    frames: [update('agent_message'), update('replay_complete'), update('state_update'), reply],
    marker: 1,
  },
  'another session interleaves before the reply': {
    frames: [
      update('replay_complete', 'child'),
      update('replay_complete'),
      update('agent_message', 'other'),
      update('state_update'),
      reply,
    ],
    marker: 1,
  },
};

const BROKEN = {
  'the marker trails the reply': [update('agent_message'), update('state_update'), reply, update('replay_complete')],
  'no marker': [update('agent_message'), update('state_update'), reply],
  'two markers': [update('replay_complete'), update('replay_complete'), update('state_update'), reply],
  'an item between the marker and the reply': [
    update('replay_complete'),
    update('agent_message'),
    update('state_update'),
    reply,
  ],
  'no state snapshot': [update('replay_complete'), reply],
  'an error reply': [
    update('replay_complete'),
    update('state_update'),
    { jsonrpc: '2.0', id: 2, error: { code: -32602, message: 'cwd mismatch' } },
  ],
  'no reply': [update('replay_complete'), update('state_update')],
};

for (const [name, { frames, marker }] of Object.entries(CLOSED)) {
  test(`expectReplayComplete accepts: ${name}`, () => {
    assert.equal(expectReplayComplete(frames, SESSION, 2), marker);
  });
}

for (const [name, frames] of Object.entries(BROKEN)) {
  test(`expectReplayComplete rejects: ${name}`, () => {
    assert.throws(() => expectReplayComplete(frames, SESSION, 2));
  });
}

test('queueStateAfterReply takes the snapshot after the reply, not one before it', () => {
  const frames = [queue(['stale']), update('replay_complete'), update('state_update'), reply, queue(['live'])];
  assert.deepEqual(queueStateAfterReply(frames, SESSION, 2)?.params?.refs, ['live']);
});
