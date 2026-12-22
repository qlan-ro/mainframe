import { check, expectEqual, expectError, expectResult } from '../expect.mjs';
import { messages, ofType, states } from './transcript.mjs';
import { agentEchoed, finishWork, QUIET_MS, runTurn, startTurn, stateIndex, TURN_TIMEOUT_MS } from './turns.mjs';

const TEXT = 'ACP conformance: first fixture prompt';

async function insertIdle(ctx) {
  const { peer } = await ctx.connect('prompt');
  const { sessionId } = await ctx.newSession(peer);
  const turn = await runTurn(ctx, peer, sessionId, TEXT);
  const updates = peer.updates(sessionId, turn.start);
  const entities = messages(updates);
  expectEqual(ofType(entities, 'user').length, 1, 'One submission inserts exactly one user message');
  expectEqual(entities.get(`user:${turn.messageId}`)?.text, TEXT, 'The user message carries the prompt text');
  const replies = ofType(entities, 'agent');
  check(replies.length > 0, 'The agent reports a reply message');
  if (ctx.target.expectedReply) {
    check(
      replies.some((r) => r.text.includes(ctx.target.expectedReply)),
      'The reply has the fixture text',
      () => replies.map((r) => r.text).join(' | '),
    );
  }
  const idleAt = stateIndex(peer, sessionId, turn.runningIndex, 'idle');
  expectEqual(turn.idle.stopReason, 'end_turn', 'Completed work reports idle with stopReason end_turn');
  check(
    replies.every((r) => r.firstIndex < idleAt),
    'Output for the work precedes the idle that ends it',
  );
  check(!agentEchoed(peer, turn.key), 'The idempotencyKey is never echoed in agent frames');
}

async function idempotentRetry(ctx) {
  const { peer } = await ctx.connect('retry');
  const { sessionId } = await ctx.newSession(peer);
  const first = await runTurn(ctx, peer, sessionId, TEXT);
  const mark = peer.mark;
  const retry = ctx.prompt(peer, sessionId, TEXT, { key: first.key });
  const result = expectResult(await retry.response(TURN_TIMEOUT_MS), 'A retry with a recorded key succeeds');
  expectEqual(
    result.messageId,
    first.messageId,
    'A retry with a recorded idempotencyKey returns the original messageId',
  );
  await peer.settle(QUIET_MS);
  const after = peer.updates(sessionId, mark);
  const newUsers = ofType(messages(after), 'user').filter((u) => u.messageId !== first.messageId);
  expectEqual(newUsers.length, 0, 'A recognized retry inserts no second user message');
  check(!states(after).some((u) => u.state === 'running'), 'A recognized retry starts no second round of work');
  for (const key of ['', 'k'.repeat(256)]) {
    const bad = ctx.prompt(peer, sessionId, TEXT, { key });
    expectError(await bad.response(), -32602, `An idempotencyKey of length ${key.length} is rejected with -32602`);
  }
  await peer.settle(QUIET_MS);
  expectEqual(ofType(messages(peer.updates(sessionId, mark)), 'user').length, 0, 'Rejected prompts insert nothing');
}

async function whileBusy(ctx) {
  const { peer } = await ctx.connect('busy');
  const { sessionId } = await ctx.newSession(peer);
  const first = await startTurn(ctx, peer, sessionId, 'ACP conformance: long first prompt');
  const second = ctx.prompt(peer, sessionId, 'ACP conformance: prompt sent while busy');
  const result = expectResult(
    await second.response(TURN_TIMEOUT_MS * 2),
    'A prompt during active work is not rejected',
  );
  check(result.messageId && result.messageId !== first.messageId, 'Distinct submissions get distinct messageIds');
  await ctx.waitUserMessage(peer, sessionId, result.messageId, { from: first.start });
  await finishWork(ctx, peer, sessionId, first.start);
  const users = ofType(messages(peer.updates(sessionId, first.start)), 'user');
  expectEqual(
    users.map((u) => u.messageId).sort(),
    [first.messageId, result.messageId].sort(),
    'Both prompts insert once',
  );
}

async function contentRules(ctx) {
  const { peer, init } = await ctx.connect('content');
  const { sessionId } = await ctx.newSession(peer);
  const mark = peer.mark;
  const custom = [
    { type: 'text', text: 'x' },
    { type: '_com.example/fixture_block', data: 'x' },
  ];
  expectError(
    await ctx.prompt(peer, sessionId, '', { prompt: custom }).response(),
    -32602,
    'An unknown block is -32602',
  );
  if (!init.capabilities.session.prompt?.image) {
    const image = [{ type: 'image', data: 'iVBORw0KGgo=', mimeType: 'image/png' }];
    expectError(
      await ctx.prompt(peer, sessionId, '', { prompt: image }).response(),
      -32602,
      'Unadvertised image is -32602',
    );
  }
  await peer.settle(QUIET_MS);
  expectEqual(ofType(messages(peer.updates(sessionId, mark)), 'user').length, 0, 'Rejected prompts insert nothing');
  const uri = `file://${ctx.target.cwd}/fixture-notes.md`;
  const blocks = [
    { type: 'text', text: 'Read this fixture' },
    { type: 'resource_link', uri, name: 'fixture-notes.md' },
  ];
  const turn = await runTurn(ctx, peer, sessionId, '', { prompt: blocks });
  const user = messages(peer.updates(sessionId, turn.start)).get(`user:${turn.messageId}`);
  const types = user.blocks.map((b) => b.type);
  check(types.indexOf('text') < types.indexOf('resource_link'), 'Baseline resource_link is kept, in order', () =>
    JSON.stringify(user.blocks),
  );
  check(
    user.blocks.some((b) => b.uri === uri),
    'The inserted message keeps the resource link URI',
  );
}

async function cancel(ctx) {
  const { peer } = await ctx.connect('cancel');
  const { sessionId } = await ctx.newSession(peer);
  const turn = await startTurn(ctx, peer, sessionId, 'ACP conformance: prompt to cancel');
  peer.notify('session/cancel', { sessionId });
  const idle = await ctx.waitState(peer, sessionId, 'idle', { from: turn.runningIndex, timeoutMs: TURN_TIMEOUT_MS });
  expectEqual(idle.stopReason, 'cancelled', 'Cancelled foreground work ends with idle stopReason cancelled');
  const cancelledAt = stateIndex(peer, sessionId, turn.runningIndex, 'idle');
  const next = await runTurn(ctx, peer, sessionId, 'ACP conformance: prompt after cancel');
  check(next.runningIndex > cancelledAt, 'New work starts only after the cancelled idle');
  expectEqual(next.idle.stopReason, 'end_turn', 'A prompt after cancel completes normally');
  const notices = peer.updates(sessionId, turn.start).filter((update) => update.sessionUpdate === 'notice');
  expectEqual(notices.length, 0, 'A cancel that stops the work raises no notice');
}

export default [
  { id: 'prompt.insert-idle', spec: 'prompt-lifecycle#2-prompt-accepted', run: insertIdle },
  { id: 'prompt.idempotent-retry', spec: 'prompt-lifecycle#retrying-a-prompt', run: idempotentRetry },
  { id: 'prompt.while-busy', spec: 'prompt-lifecycle#prompts-during-active-work', run: whileBusy },
  { id: 'prompt.content-rules', spec: 'prompt-lifecycle#1-user-message', run: contentRules },
  { id: 'prompt.cancel', spec: 'prompt-lifecycle#cancellation', run: cancel },
];
