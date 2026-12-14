/** Plans over the plane: a replay's plans land at its reply, a cursor resume resends the whole set, and a plan never settles a gate. */
import { expect, it } from 'vitest';
import type { PlanContent, SessionUpdate } from '@qlan-ro/mainframe-types';
import { attachedRig, STAGED, type PlaneRig } from './acp-plane-kit';
import { CHAT_ID, flushMicrotasks } from './acp-test-kit';

const steps: PlanContent = {
  type: 'items',
  planId: 'todos',
  entries: [{ content: 'Ship', priority: 'medium', status: 'in_progress' }],
};
const proposal: PlanContent = { type: 'markdown', planId: 'plan-proposal-r1', content: '## Ship' };
const show = (plan: PlanContent): SessionUpdate => ({ sessionUpdate: 'plan_update', plan });
const shown = (rig: PlaneRig) => rig.events.flatMap((event) => (event.type === 'plans.updated' ? [event.plans] : []));

/** A resume after a gap whose reply carries `reply`, with `frames` sent before it. */
async function resume(rig: PlaneRig, reply: object, frames: SessionUpdate[]): Promise<void> {
  rig.client.nextResumeMeta = reply;
  rig.client.emitGap();
  await flushMicrotasks();
  for (const frame of frames) rig.client.emitUpdate(CHAT_ID, frame);
  rig.complete();
  await flushMicrotasks();
}

it('shows the plans a full replay sends before its reply once, at the reply, dropping any it no longer sends', async () => {
  const rig = await attachedRig();
  rig.client.emitUpdate(CHAT_ID, show(proposal));
  rig.events.length = 0;

  await resume(rig, { fullReplay: true, itemCount: 1 }, [
    { sessionUpdate: 'agent_message', messageId: 'base', content: [], _meta: { '_mainframe.dev': { created: true } } },
    show(steps),
    show(steps),
  ]);

  expect(shown(rig)).toEqual([[steps]]);
});

it('keeps only what a cursor resume sends, since it resends every current plan', async () => {
  const revision = (number: number) => ({ epoch: 'e1', revision: number });
  const rig = await attachedRig({ capabilities: { ...STAGED, revisionCursors: true }, cursor: revision(1) });
  rig.client.emitUpdate(CHAT_ID, show(steps));
  rig.client.emitUpdate(CHAT_ID, show(proposal));
  rig.events.length = 0;

  await resume(rig, { cursor: revision(2) }, [show(steps)]);

  expect(rig.cursors()).toEqual([{ type: '_mainframe.dev/revision', ...revision(1) }]);
  expect(shown(rig).slice(-1)).toEqual([[steps]]);
});

it('leaves a gate open while its proposal comes and goes', async () => {
  const rig = await attachedRig();
  rig.client.emitUpdate(CHAT_ID, show(proposal));
  rig.client.emitPermissionRequest('gate-r1', {
    sessionId: CHAT_ID,
    title: 'Approve the plan',
    options: [{ optionId: 'allow-once', name: 'Approve', kind: 'allow_once' }],
  });
  rig.client.emitUpdate(CHAT_ID, { sessionUpdate: 'plan_removed', planId: proposal.planId });

  expect(rig.events.map((event) => event.type)).toEqual(['plans.updated', 'permission.requested', 'plans.updated']);
  expect(shown(rig)).toEqual([[proposal], []]);
});
