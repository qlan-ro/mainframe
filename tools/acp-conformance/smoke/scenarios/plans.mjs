// A plan proposal is presentation: it appears before the gate that asks for
// approval, settles nothing while it is only shown, and leaves once the gate
// is answered.

import { check, expectEqual } from '../expect.mjs';
import {
  CANCELLED_OUTCOME,
  expectCancelRequest,
  expectFrame,
  expectRequest,
  indexOf,
  isCancelFor,
  isState,
  offeredOption,
  quietPeriod,
  requestIndex,
  selectedOutcome,
  sharedSession,
  statesAfter,
  subjectToolCall,
  toolStatuses,
} from './flow-steps.mjs';
import { finishWork, startTurn } from './turns.mjs';

const isPlanRemoved = (sessionId, planId) => (m) =>
  m.method === 'session/update' &&
  m.params?.sessionId === sessionId &&
  m.params.update?.sessionUpdate === 'plan_removed' &&
  m.params.update.planId === planId;

/** The last plan published on `peer` before frame `before`, from `from` on. */
function planBefore(peer, sessionId, from, before) {
  return peer
    .updates(sessionId, from)
    .filter((u) => u.sessionUpdate === 'plan_update' && u.index < before)
    .at(-1);
}

/** While the gate is open and unanswered, showing its plan changes nothing. */
async function checkShownOnly(owner, observer, { sessionId, gate, planId, blockedAt }) {
  await quietPeriod(owner);
  const removed = owner.incoming(blockedAt).filter(({ message }) => isPlanRemoved(sessionId, planId)(message));
  expectEqual(removed.length, 0, 'An unanswered proposal stays published');
  const resumed = statesAfter(owner, sessionId, blockedAt);
  check(resumed.length === 0, 'Showing the plan does not resume work while its gate is open', () =>
    resumed.map((u) => u.state).join(),
  );
  const settled = [owner, observer].some((peer) =>
    peer.incoming().some(({ message }) => isCancelFor(message, gate.id)),
  );
  check(!settled, 'Showing the plan does not settle its gate');
  const toolCallId = subjectToolCall(gate);
  const statuses = toolCallId ? toolStatuses(owner, sessionId, toolCallId) : [];
  check(!statuses.includes('completed'), 'The proposal does not complete before its gate is answered');
}

async function proposalGate(ctx) {
  const { owner, observer, sessionId } = await sharedSession(ctx, 'plan');
  const observerStart = observer.mark;
  const turn = await startTurn(ctx, owner, sessionId, 'ACP conformance: propose a plan');
  const asked = 'Approving the proposal goes through a permission gate';
  const gate = await expectRequest(owner, 'session/request_permission', sessionId, asked, turn.start);
  const proposal = planBefore(owner, sessionId, turn.start, requestIndex(owner, gate.id));
  check(proposal, 'The proposed plan is published as plan_update before its gate');
  const { planId } = proposal.plan;
  const body = proposal.plan.type === 'markdown' ? proposal.plan.content : proposal.plan.entries;
  check(body?.length > 0, 'The published proposal has content', () => JSON.stringify(proposal.plan));
  const copy = await expectRequest(observer, 'session/request_permission', sessionId, asked, observerStart);
  const seen = planBefore(observer, sessionId, observerStart, requestIndex(observer, copy.id));
  expectEqual(seen?.plan.planId, planId, 'Every connection that receives the gate sees its plan first');
  const blocked = 'While the proposal waits for approval the session reports requires_action';
  await expectFrame(owner, isState(sessionId, 'requires_action'), blocked, { from: turn.runningIndex });
  const blockedAt = indexOf(owner, isState(sessionId, 'requires_action'), turn.runningIndex);
  await checkShownOnly(owner, observer, { sessionId, gate, planId, blockedAt });
  const answeredAt = owner.mark;
  owner.respond(gate.id, selectedOutcome(offeredOption(gate, 'allow_once', 'The gate offers an allow_once option')));
  const removed = 'A settled proposal is withdrawn with plan_removed';
  const settles = { timeoutMs: ctx.timeoutMs };
  await expectFrame(owner, isPlanRemoved(sessionId, planId), removed, { from: answeredAt, ...settles });
  await expectFrame(observer, isPlanRemoved(sessionId, planId), `${removed} on every connection`, {
    from: observerStart,
    ...settles,
  });
  await expectCancelRequest(observer, copy.id, 'The answered gate is withdrawn on the other connection', observerStart);
  observer.respond(copy.id, CANCELLED_OUTCOME);
  const idle = await finishWork(ctx, owner, sessionId, answeredAt);
  expectEqual(idle.stopReason, 'end_turn', 'The approved turn ends with idle end_turn');
  const removedAt = indexOf(owner, isPlanRemoved(sessionId, planId), answeredAt);
  const republished = owner.updates(sessionId, removedAt).filter((u) => u.plan?.planId === planId);
  expectEqual(republished.length, 0, 'A removed proposal is not published again');
}

export default [{ id: 'plan.proposal-gate', spec: 'agent-plan#removing-plans', run: proposalGate }];
