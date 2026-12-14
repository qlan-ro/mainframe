// A delegated subagent exposed as a child session: announced on its parent
// before anything names it, closed per child on replay, and never driven by
// the client.

import { check, expectEqual, expectError, expectResult } from '../expect.mjs';
import { quietPeriod } from './flow-steps.mjs';
import { listAll } from './sessions.mjs';
import { states } from './transcript.mjs';
import { runTurn } from './turns.mjs';

const CONTENT = new Set([
  'agent_message',
  'agent_message_chunk',
  'agent_thought',
  'agent_thought_chunk',
  'tool_call_update',
  'session_message',
  'session_message_chunk',
]);

const STARTS_WORK = new Set(['user_message', 'user_message_chunk', 'state_update']);

/** Whether an agent frame carries `childId` as its session or as a message's sender or recipient. */
function namesChild(message, childId) {
  const { params } = message;
  return (
    params?.sessionId === childId ||
    params?.update?.senderSessionId === childId ||
    params?.update?.recipientSessionId === childId
  );
}

const announcements = (peer, sessionId, from) =>
  peer.updates(sessionId, from).filter((u) => u.sessionUpdate === 'subagent_update');

/** A session whose one turn delegated work to a subagent, with the child it announced. */
async function delegated(ctx, label) {
  const { peer } = await ctx.connect(label);
  const created = await ctx.newSession(peer);
  const turn = await runTurn(ctx, peer, created.sessionId, 'ACP conformance: delegate the count');
  const announcement = announcements(peer, created.sessionId, turn.start)[0];
  check(announcement, 'A delegated subagent is announced with subagent_update on its parent session');
  const childId = announcement.sessionId;
  check(childId && childId !== created.sessionId, 'The announced child has a sessionId of its own');
  return { peer, created, turn, announcement, childId };
}

async function announce(ctx) {
  const { peer, created, turn, announcement, childId } = await delegated(ctx, 'subagent');
  const early = peer
    .incoming(turn.start)
    .filter(({ message, index }) => index < announcement.index && namesChild(message, childId));
  expectEqual(early.length, 0, 'Nothing names a child before the parent announces it');
  const child = peer.updates(childId, announcement.index);
  check(
    child.some((u) => CONTENT.has(u.sessionUpdate)),
    "The child's own work arrives under its sessionId",
  );
  const users = child.filter((u) => u.sessionUpdate.startsWith('user_message'));
  expectEqual(users.length, 0, 'A message the child received is never reported as a user message');
  const last = states(child).at(-1);
  expectEqual(last?.state, 'idle', 'A child whose launch finished reports idle');
  expectEqual(last.stopReason, 'end_turn', 'A child whose launch completed ends with end_turn');
  const mirrored = announcements(peer, created.sessionId, announcement.index).filter(
    (u) => u.sessionId === childId && u.state,
  );
  if (mirrored.length) expectEqual(mirrored.at(-1).state.state, last.state, "The parent's mirror matches the child");
  const listed = await listAll(peer, {}, { prerequisite: true });
  check(!listed.some((s) => s.sessionId === childId), 'session/list never returns a child session');
}

/** Checks one announced child's frames within a replay that ends at `answeredAt`. */
function checkReplayedChild(peer, child, { start, answeredAt }) {
  const frames = peer.incoming(start).filter(({ index }) => index < answeredAt);
  const named = frames.filter(({ message }) => namesChild(message, child.sessionId));
  check(
    named.every(({ index }) => index > child.index),
    'A replayed child is announced before anything names it',
  );
  const updates = peer.updates(child.sessionId, start).filter((u) => u.index < answeredAt);
  const markers = updates.filter((u) => u.sessionUpdate === 'replay_complete');
  expectEqual(markers.length, 1, 'Each child announced during the replay gets exactly one replay_complete');
  const history = updates.filter((u) => u.index < markers[0].index);
  check(
    history.some((u) => CONTENT.has(u.sessionUpdate)),
    "The child's history is replayed under its sessionId",
  );
  const replayedStates = history.filter((u) => u.sessionUpdate === 'state_update');
  expectEqual(replayedStates.length, 0, "A child's state_update is never replayed");
}

async function replay(ctx) {
  const seeded = await delegated(ctx, 'subagent-seed');
  const { peer } = await ctx.connect('subagent-replay');
  const { sessionId } = seeded.created;
  const handle = peer.request('session/resume', {
    sessionId,
    cwd: ctx.target.cwd,
    mcpServers: [],
    replayFrom: { type: 'start' },
  });
  expectResult(await handle.response(30_000), 'session/resume with replayFrom start succeeds');
  const answeredAt = peer.responseIndex(handle.id);
  const root = peer.updates(sessionId, handle.index).filter((u) => u.index < answeredAt);
  const markers = root.filter((u) => u.sessionUpdate === 'replay_complete');
  expectEqual(markers.length, 1, 'Exactly one replay_complete closes the parent replay');
  const children = root.filter((u) => u.sessionUpdate === 'subagent_update' && u.index < markers[0].index);
  check(children.length > 0, 'Replaying the parent announces the child sessions of its history');
  const firsts = children.filter((u, i) => children.findIndex((c) => c.sessionId === u.sessionId) === i);
  for (const child of firsts) checkReplayedChild(peer, child, { start: handle.index, answeredAt });
}

/** Client requests a child does not permit, each with the params it would need on an ordinary session. */
function childRequests(childId, cwd, option) {
  const text = [{ type: 'text', text: 'ACP conformance: this request must be refused' }];
  return [
    ['session/prompt', { sessionId: childId, prompt: text }],
    ['session/resume', { sessionId: childId, cwd, mcpServers: [] }],
    ['session/set_config_option', { sessionId: childId, configId: option.configId, ...current(option) }],
    ['session/set_title', { sessionId: childId, title: 'ACP conformance child title' }],
    ['session/close', { sessionId: childId }],
    ['session/delete', { sessionId: childId }],
  ];
}

const current = (option) =>
  option.type === 'boolean'
    ? { type: 'boolean', value: option.currentValue }
    : { type: 'id', value: option.currentValue };

async function restricted(ctx) {
  const { peer, created, announcement, childId } = await delegated(ctx, 'subagent-owner');
  const { sessionId } = created;
  const option = created.configOptions[0];
  check(option, 'The parent session advertises a config option to probe with');
  const mark = peer.mark;
  for (const [method, params] of childRequests(childId, ctx.target.cwd, option)) {
    expectError(await peer.call(method, params), -32602, `${method} naming a child session is refused with -32602`);
  }
  if (!announcement.capabilities?.cancel) peer.notify('session/cancel', { sessionId: childId });
  await quietPeriod(peer);
  const started = peer.updates(sessionId, mark).filter((u) => STARTS_WORK.has(u.sessionUpdate));
  const touched = [...started, ...peer.updates(childId, mark)];
  check(touched.length === 0, 'Requests refused for a child start no work on the child or its parent', () =>
    touched.map((u) => u.sessionUpdate).join(),
  );
  const listed = await listAll(peer, {}, { prerequisite: true });
  check(
    listed.some((s) => s.sessionId === sessionId),
    'Refused child requests leave the parent listed',
  );
  const probe = { sessionId, configId: option.configId, ...current(option) };
  const kept = await peer.call('session/set_config_option', probe);
  expectResult(kept, 'Refused child requests leave the parent active on the connection');
}

export default [
  { id: 'subagent.announce', spec: 'subagents#announcing-a-child-session', run: announce },
  { id: 'subagent.replay', spec: 'session-setup#child-sessions', run: replay },
  { id: 'subagent.restricted', spec: 'subagents#restricted-methods', run: restricted },
];
