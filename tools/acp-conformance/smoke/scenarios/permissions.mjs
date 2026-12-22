// A tool gate observed by two connections: one answers with an offered
// option, or a peer cancels the foreground work.

import { check, expectEqual } from '../expect.mjs';
import {
  CANCELLED_OUTCOME,
  checkOptionIds,
  expectCancelRequest,
  expectFrame,
  expectRequest,
  indexOf,
  isState,
  offeredOption,
  quietPeriod,
  reportedToolCall,
  selectedOutcome,
  sharedSession,
  statesAfter,
  subjectToolCall,
  toolStatuses,
} from './flow-steps.mjs';
import { finishWork, startTurn } from './turns.mjs';

/** Starts the gated turn on a session both connections observe; returns each copy of the gate. */
export async function openGate(ctx, label) {
  const { owner, observer, sessionId } = await sharedSession(ctx, label);
  const observerStart = observer.mark;
  const turn = await startTurn(ctx, owner, sessionId, 'ACP conformance: run the gated tool');
  const rule = 'The agent asks permission before the gated tool runs';
  const gate = await expectRequest(owner, 'session/request_permission', sessionId, rule, turn.start);
  const copy = await expectRequest(
    observer,
    'session/request_permission',
    sessionId,
    'Every connection observing the session receives the gate',
    observerStart,
  );
  expectEqual(copy.id, gate.id, 'Each connection receives the gate under the same request id');
  checkOptionIds(gate);
  const toolCallId = subjectToolCall(gate);
  check(toolCallId, 'A gate for a tool call names that tool call in its subject', () => JSON.stringify(gate.params));
  const blocked = 'While foreground work waits on the gate the session reports requires_action';
  await expectFrame(owner, isState(sessionId, 'requires_action'), blocked, { from: turn.runningIndex });
  return { owner, observer, sessionId, turn, gate, copy, toolCallId, observerStart };
}

async function offeredOptionAnswer(ctx) {
  const { owner, observer, sessionId, gate, copy, toolCallId, observerStart } = await openGate(ctx, 'permission');
  const allow = offeredOption(gate, 'allow_once', 'The gate offers an allow_once option to select');
  const answeredAt = owner.mark;
  owner.respond(gate.id, selectedOutcome(allow));
  const withdrawn = 'A gate answered on one connection is withdrawn on the others with $/cancel_request';
  await expectCancelRequest(observer, copy.id, withdrawn, observerStart);
  observer.respond(copy.id, CANCELLED_OUTCOME);
  const resumed = 'Once the gate is answered, foreground work reports running again';
  await expectFrame(owner, isState(sessionId, 'running'), resumed, { from: answeredAt });
  const idle = await finishWork(ctx, owner, sessionId, answeredAt);
  expectEqual(idle.stopReason, 'end_turn', 'The answered turn ends with idle end_turn');
  check(reportedToolCall(owner, sessionId, toolCallId), 'The gate subject names a tool call the session reports');
  const statuses = toolStatuses(owner, sessionId, toolCallId);
  expectEqual(statuses.at(-1), 'completed', 'After its gate is answered the tool call reaches a final status');
  const repeats = owner.incoming(answeredAt).filter(({ message }) => message.id === gate.id && 'method' in message);
  expectEqual(repeats.length, 0, 'An answered gate is never sent again to the connection that answered it');
}

async function peerCancel(ctx) {
  const { owner, observer, sessionId, gate, copy, toolCallId } = await openGate(ctx, 'permission-cancel');
  const ownerAt = owner.mark;
  const observerAt = observer.mark;
  observer.notify('session/cancel', { sessionId });
  const withdrawn = 'session/cancel withdraws each pending permission request with $/cancel_request';
  await expectCancelRequest(observer, copy.id, withdrawn, observerAt);
  observer.respond(copy.id, CANCELLED_OUTCOME);
  await expectCancelRequest(owner, gate.id, `${withdrawn}, on every connection that holds it`, ownerAt);
  for (const [peer, from] of [
    [owner, ownerAt],
    [observer, observerAt],
  ]) {
    const idle = await expectFrame(peer, isState(sessionId, 'idle'), 'Cancelled work ends with idle', { from });
    expectEqual(idle.params.update.stopReason, 'cancelled', 'A peer cancel ends the work with stopReason cancelled');
  }
  const idleAt = indexOf(owner, isState(sessionId, 'idle'), ownerAt);
  owner.respond(gate.id, selectedOutcome(offeredOption(gate, 'allow_once', 'The gate offers an allow_once option')));
  await quietPeriod(owner);
  const later = statesAfter(owner, sessionId, idleAt);
  check(later.length === 0, 'A late answer to a withdrawn gate does not resume the cancelled work', () =>
    later.map((u) => u.state).join(),
  );
  const statuses = toolStatuses(owner, sessionId, toolCallId);
  check(!statuses.includes('completed'), 'Cancellation never lets the gated tool call complete', () => statuses.join());
}

export default [
  { id: 'permission.offered-option', spec: 'tool-calls#requesting-permission', run: offeredOptionAnswer },
  { id: 'permission.peer-cancel', group: 'permission-cancel', spec: 'prompt-lifecycle#cancellation', run: peerCancel },
];
