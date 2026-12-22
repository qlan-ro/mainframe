// The mock-cli recordings each fixture group replays. Every recording file in
// a group is the same flow, so no scenario depends on which session gets
// which file. Flow ids carry the file index so gates never repeat an id.

export const REPLY_TEXT = 'ACP conformance fixture reply.';
const MODEL = 'claude-haiku-4-5-20251001';
const USAGE = { input_tokens: 8, output_tokens: 6 };
const TURNS_PER_SESSION = 6;
const RESULT = { total_cost_usd: 0, usage: USAGE, subtype: 'success', is_error: false };

const out = (method, args, delayMs) => ({ dir: 'out', method, args, delayMs });
const said = (text, delayMs) => out('onMessage', [[{ type: 'text', text }], { model: MODEL, usage: USAGE }], delayMs);
const toolUse = (id, name, input, delayMs) =>
  out('onMessage', [[{ type: 'tool_use', id, name, input }], { model: MODEL, usage: USAGE }], delayMs);
const toolResult = (toolUseId, content, delayMs) =>
  out('onToolResult', [[{ type: 'tool_result', toolUseId, content, isError: false }]], delayMs);
const prompt = (delayMs) => ({ dir: 'in', method: 'sendMessage', args: ['ACP conformance prompt'], delayMs });
const answer = (request, delayMs) => ({ dir: 'in', method: 'respondToPermission', args: [request], delayMs });
const ndjson = (lines) => `${lines.map((line) => JSON.stringify(line)).join('\n')}\n`;

/** The standard group: N plain turns, each answering the next prompt after `turnMs`. */
export function recording(turnMs) {
  const lines = [out('onInit', ['acp-conformance-session'], 0)];
  for (let turn = 0, at = 0; turn < TURNS_PER_SESSION; turn += 1, at += turnMs + 200) {
    lines.push(prompt(at));
    lines.push(out('onMessage', [[{ type: 'text', text: REPLY_TEXT }], { model: MODEL, usage: USAGE }], at + turnMs));
    lines.push(out('onResult', [RESULT], at + turnMs + 100));
  }
  return ndjson(lines);
}

/**
 * One gated tool: the tool call and its gate, then after an answer the tool's
 * result and the reply. With `interrupted`, a Stop comes first and the CLI
 * ends the turn as interrupted; the answered path after it replays only if
 * the daemon passes a late answer on to the provider.
 */
function gatedTurn(index, { tool, input, result, lead }, { interrupted = false } = {}) {
  const toolUseId = `toolu_acp_${tool.toLowerCase()}_${index}`;
  const request = { requestId: `acp-${tool.toLowerCase()}-${index}`, toolName: tool, toolUseId, input };
  const stop = [
    { dir: 'in', method: 'interrupt', args: [], delayMs: 350 },
    out('onResult', [{ ...RESULT, subtype: 'error_during_execution' }], 380),
  ];
  return [
    out('onInit', [`acp-conformance-${tool.toLowerCase()}-${index}`], 0),
    prompt(0),
    said(lead, 100),
    toolUse(toolUseId, tool, input, 200),
    out('onPermission', [{ ...request, suggestions: [] }], 300),
    ...(interrupted ? stop : []),
    answer({ ...request, behavior: 'allow' }, 400),
    toolResult(toolUseId, result, 500),
    said(REPLY_TEXT, 600),
    out('onResult', [RESULT], 700),
  ];
}

const QUESTION = {
  question: 'Which fixture widget should the summary start with?',
  header: 'Widget',
  multiSelect: false,
  options: [
    { label: 'Alpha', description: 'The first fictional widget' },
    { label: 'Beta', description: 'The second fictional widget' },
  ],
};
export const PLAN_TEXT = '# Fixture plan\n\n1. Read fixture-notes.md.\n2. Summarize the three fictional widgets.';
export const CHILD_PROMPT = 'Count the widgets described in fixture-notes.md and report the number.';
export const CHILD_REPLY = 'fixture-notes.md describes three widgets.';

const BASH = {
  tool: 'Bash',
  input: { command: 'cat fixture-notes.md', description: 'Read the fixture notes' },
  result: '# Fixture notes\n\nThree fictional widgets.',
  lead: 'I will read the fixture notes.',
};
const permission = (index) => gatedTurn(index, BASH);
const permissionCancel = (index) => gatedTurn(index, BASH, { interrupted: true });

const elicitation = (index) =>
  gatedTurn(index, {
    tool: 'AskUserQuestion',
    input: { questions: [QUESTION] },
    result: 'Your questions have been answered. You can now continue with these answers in mind.',
    lead: 'I need one choice before I summarize.',
  });

const plan = (index) =>
  gatedTurn(index, {
    tool: 'ExitPlanMode',
    input: { plan: PLAN_TEXT },
    result: 'User has approved your plan. You can now start coding.',
    lead: 'Here is my plan.',
  });

/** A foreground Task launch whose child reads the notes and answers, all in one turn. */
function subagent(index) {
  const launch = `toolu_acp_task_${index}`;
  const child = (block) => ({ ...block, parentToolUseId: launch });
  const bash = `toolu_acp_child_bash_${index}`;
  const input = { subagent_type: 'general-purpose', description: 'Count the fixture widgets', prompt: CHILD_PROMPT };
  const work = [
    child({ type: 'tool_use', id: bash, name: 'Bash', input: { command: 'grep -c widget fixture-notes.md' } }),
    child({ type: 'tool_result', toolUseId: bash, content: '3', isError: false }),
    child({ type: 'text', text: CHILD_REPLY }),
  ];
  return [
    out('onInit', [`acp-conformance-subagent-${index}`], 0),
    prompt(0),
    said('I will delegate the count to a subagent.', 100),
    toolUse(launch, 'Task', input, 200),
    out('onSubagentChild', [launch, work], 400),
    toolResult(launch, CHILD_REPLY, 700),
    said(REPLY_TEXT, 800),
    out('onResult', [RESULT], 900),
  ];
}

const FLOWS = { permission, 'permission-cancel': permissionCancel, elicitation, plan, subagent };

/** The fixture groups, in run order. `standard` holds every scenario that needs only plain turns. */
export const GROUPS = ['standard', ...Object.keys(FLOWS)];

/** The NDJSON body of recording file `index` of `group`. */
export function groupRecording(group, index, turnMs) {
  if (group === 'standard') return recording(turnMs);
  const flow = FLOWS[group];
  if (!flow) throw new Error(`unknown fixture group "${group}"; known groups: ${GROUPS.join(', ')}`);
  return ndjson(flow(index));
}
