// Shared steps for scenarios that drive agent requests: permission gates,
// forms, plan proposals and child sessions.

import { check, ConformanceError, expectResult } from '../expect.mjs';
import { QUIET_MS, TURN_TIMEOUT_MS } from './turns.mjs';

export const FORM_CAPABILITIES = { elicitation: { form: {} } };

/**
 * An owner that created a session and an observer that resumed it, both
 * holding agent requests. `owner` and `observer` are each role's standard client capabilities.
 */
export async function sharedSession(ctx, label, { owner = {}, observer = {} } = {}) {
  const first = await ctx.connect(`${label}-owner`, { capabilities: owner, holdRequests: true });
  const { sessionId } = await ctx.newSession(first.peer);
  const second = await ctx.connect(`${label}-observer`, { capabilities: observer, holdRequests: true });
  const resumed = await second.peer.call('session/resume', { sessionId, cwd: ctx.target.cwd, mcpServers: [] });
  expectResult(resumed, 'A second connection resumes the session so it is active on both');
  return { owner: first.peer, observer: second.peer, sessionId };
}

/** The first agent message from `from` on matching `predicate`; a timeout fails as `rule`. */
export async function expectFrame(peer, predicate, rule, { from = 0, timeoutMs = TURN_TIMEOUT_MS } = {}) {
  try {
    return await peer.waitFor(predicate, { from, timeoutMs, label: rule });
  } catch (error) {
    throw new ConformanceError(rule, error.message);
  }
}

/** The agent's `method` request for `sessionId`, from `from` on. */
export function expectRequest(peer, method, sessionId, rule, from = 0) {
  return expectFrame(peer, (m) => m.method === method && 'id' in m && m.params?.sessionId === sessionId, rule, {
    from,
  });
}

/** The agent's `$/cancel_request` for its own request `id`; it follows an answer or a cancel, not model work. */
export function expectCancelRequest(peer, id, rule, from = 0) {
  return expectFrame(peer, (m) => isCancelFor(m, id), rule, { from, timeoutMs: peer.defaultTimeoutMs });
}

export function isCancelFor(message, id) {
  return message.method === '$/cancel_request' && !('id' in message) && message.params?.requestId === id;
}

/** Index of the agent request `id` in `peer`'s frames. */
export function requestIndex(peer, id) {
  return peer.incoming().find(({ message }) => message.id === id && 'method' in message)?.index;
}

/** The offered option of `kind`, which a client can select by its id. */
export function offeredOption(request, kind, rule) {
  const option = request.params.options.find((o) => o.kind === kind);
  check(option, rule, () => `offered: ${JSON.stringify(request.params.options)}`);
  return option;
}

/** Offered option ids are unique within the request. */
export function checkOptionIds(request) {
  const ids = request.params.options.map((o) => o.optionId);
  check(new Set(ids).size === ids.length, 'Permission option ids are unique within the request', () => ids.join());
}

/** The tool call a permission request names in its standard `subject`, when it names one. */
export function subjectToolCall(request) {
  const subject = request.params.subject;
  return subject?.type === 'tool_call' ? subject.toolCall?.toolCallId : undefined;
}

/** Every status `toolCallId` was reported with on `sessionId`, in order. */
export function toolStatuses(peer, sessionId, toolCallId, from = 0) {
  return peer
    .updates(sessionId, from)
    .filter((u) => u.sessionUpdate === 'tool_call_update' && u.toolCallId === toolCallId && u.status)
    .map((u) => u.status);
}

/** Whether `sessionId` reported any tool call `toolCallId`. */
export function reportedToolCall(peer, sessionId, toolCallId) {
  return peer.updates(sessionId).some((u) => u.sessionUpdate === 'tool_call_update' && u.toolCallId === toolCallId);
}

/** The state updates of `sessionId` after frame `index`. */
export function statesAfter(peer, sessionId, index) {
  return peer.updates(sessionId, index + 1).filter((u) => u.sessionUpdate === 'state_update');
}

/** Waits for the session to go quiet and returns the frames that arrived meanwhile. */
export function quietPeriod(peer) {
  return peer.settle(QUIET_MS);
}

/** Matches a `state_update` of `sessionId` in `state`. */
export function isState(sessionId, state) {
  return (m) =>
    m.method === 'session/update' &&
    m.params?.sessionId === sessionId &&
    m.params.update?.sessionUpdate === 'state_update' &&
    m.params.update.state === state;
}

/** Index of the first frame from `from` on that matches `predicate`. */
export function indexOf(peer, predicate, from = 0) {
  return peer.incoming(from).find(({ message }) => predicate(message))?.index;
}

/** A permission answer that selects `option`. */
export const selectedOutcome = (option) => ({ outcome: { outcome: 'selected', optionId: option.optionId } });
export const CANCELLED_OUTCOME = { outcome: { outcome: 'cancelled' } };
