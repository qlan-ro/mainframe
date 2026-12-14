// The turns the self-test mock agent runs for each fixture group other than
// `standard`, following the same flows as the daemon recordings.

import { CHILD_PROMPT, CHILD_REPLY, PLAN_TEXT } from '../../smoke/recordings.mjs';

const STEP_MS = 20;
const pause = () => new Promise((resolve) => setTimeout(resolve, STEP_MS));
const text = (value) => [{ type: 'text', text: value }];
const ALLOW_REJECT = [
  { optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' },
  { optionId: 'reject-once', name: 'Reject', kind: 'reject_once' },
];
const selects = (result, options) =>
  result?.outcome?.outcome === 'selected' && options.some((o) => o.optionId === result.outcome.optionId);

/** The rest of a turn whose gate was answered: the tool's final status, the reply, idle. */
function finishTool(store, session, toolCallId, status) {
  store.setState(session, 'running');
  store.emit(session, { sessionUpdate: 'tool_call_update', toolCallId, status });
  store.reply(session);
  store.endTurn(session, 'end_turn');
}

/** A tool call that waits on a gate; `gate` adds choices or a plan proposal. */
async function gatedTool(store, session, { title, plan, choices }) {
  const toolCallId = store.id('call');
  store.emit(session, { sessionUpdate: 'tool_call_update', toolCallId, title, kind: 'execute', status: 'pending' });
  const planId = plan && store.id('plan');
  if (plan) store.emit(session, { sessionUpdate: 'plan_update', plan: { type: 'markdown', planId, content: plan } });
  const onLate = (result) => selects(result, ALLOW_REJECT) && finishTool(store, session, toolCallId, 'completed');
  const asked = store.gates.ask(session, { title, toolCallId, options: ALLOW_REJECT, choices, onLate });
  store.setState(session, 'requires_action');
  const early = plan && store.defects.has('plan-settles-on-presentation');
  const outcome = early ? { result: undefined } : await asked;
  if (plan && !early && !store.defects.has('plan-kept')) store.emit(session, { sessionUpdate: 'plan_removed', planId });
  if (outcome.cancelled) {
    store.emit(session, { sessionUpdate: 'tool_call_update', toolCallId, status: 'cancelled' });
    return store.endTurn(session, 'cancelled');
  }
  return finishTool(store, session, toolCallId, 'completed');
}

/** A foreground subagent: announced on the parent, works under its own id, ends with its launch. */
async function delegate(store, session) {
  const launch = store.id('call_task');
  const childId = `${session.id}/agent/${launch}`;
  const rawInput = { subagent_type: 'general-purpose', prompt: CHILD_PROMPT };
  const title = 'Count the fixture widgets';
  store.emit(session, {
    sessionUpdate: 'tool_call_update',
    toolCallId: launch,
    title,
    status: 'in_progress',
    rawInput,
  });
  const work = { sessionUpdate: 'agent_message', messageId: store.id('msg_child'), content: text(CHILD_REPLY) };
  if (store.defects.has('child-before-announce')) store.emit(session, work, childId);
  store.announce(session, childId, { title, state: { state: 'running' } });
  const prompt = { sessionUpdate: 'session_message', messageId: store.id('msg_prompt'), content: text(CHILD_PROMPT) };
  store.emit(session, { ...prompt, senderSessionId: session.id, recipientSessionId: childId }, childId);
  await pause();
  if (!store.defects.has('child-before-announce')) store.emit(session, work, childId);
  store.announce(session, childId, { state: { state: 'idle', stopReason: 'end_turn' } });
  store.emit(session, { sessionUpdate: 'tool_call_update', toolCallId: launch, status: 'completed' });
  store.reply(session);
  store.endTurn(session, 'end_turn');
}

const BASH = { title: 'Read the fixture notes' };

export const FLOWS = {
  permission: (store, session) => gatedTool(store, session, BASH),
  'permission-cancel': (store, session) => gatedTool(store, session, BASH),
  elicitation: (store, session) =>
    gatedTool(store, session, { title: 'Which widget first?', choices: ['Alpha', 'Beta'] }),
  plan: (store, session) => gatedTool(store, session, { title: 'Approve the plan?', plan: PLAN_TEXT }),
  subagent: (store, session) => delegate(store, session),
};
