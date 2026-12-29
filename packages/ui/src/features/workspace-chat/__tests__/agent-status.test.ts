/** What an agent's tab says (W8), and its transcript row with it (T1c): the rule, against every combination of the evidence for it. */
import type { ThreadMessage } from '@assistant-ui/react';
import type { BackgroundTask } from '@qlan-ro/mainframe-types';
import { expect, it } from 'vitest';
import { createChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import {
  findSubagentCall,
  type SubagentCall,
} from '@qlan-ro/mainframe-client-core/transcript/view-model/find-subagent-call';
import { partStatusOf } from '@qlan-ro/mainframe-client-core/transcript/view-model/part-status';
import { readAgentWork } from '@/features/chat/messages/turn/agent-work';
import { agentTiming, describeAgent, pendingCalls, sessionRuns, stoppableTask, type AgentTasks } from '../agent-status';
import { BOTH, caseInputs, expectAgreement, expectedLabel, LISTS, matrix, RESULTS, tasks } from './row-and-tab-cases';

interface World {
  result?: unknown;
  isError?: boolean;
  background?: boolean;
  list?: AgentTasks;
  live?: boolean;
  session?: string;
  partLive?: boolean;
  /** The call a permission request is for. */
  pending?: string;
  acpStatus?: string;
  children?: unknown[];
}

const parent = ({ session = 'idle', pending }: Pick<World, 'session' | 'pending'>) =>
  ({
    ...createChatThreadState('chat'),
    runState: { type: session },
    interactions: { permissions: pending ? { r: { request: { toolUseId: pending } } } : {}, queued: {} },
  }) as ReturnType<typeof createChatThreadState>;

const message = (id: string, ...content: unknown[]) => ({ id, role: 'assistant', content }) as unknown as ThreadMessage;
const callOf = (toolCallId: string, ...messages: ThreadMessage[]) => ({ type: 'tool-call', toolCallId, messages });
/** A step that is an agent itself, with a call of its own. */
const step = message('s', callOf('t-1'), callOf('inner', message('deep', callOf('t-2'))));

function describeWorld(w: World) {
  const part = {
    ...callOf('call-1', step, ...((w.children ?? []) as ThreadMessage[])),
    args: w.background ? { run_in_background: true } : {},
    result: w.result,
    isError: w.isError,
    providerMetadata: w.acpStatus ? { mainframe: { acpStatus: w.acpStatus } } : undefined,
  };
  const call = { messageId: 'm-1', part } as unknown as SubagentCall;
  return describeAgent({ call, state: parent(w), tasks: w.list ?? null, partLive: w.partLive ?? true }, w.live ?? true);
}
const labelOf = ({ status }: ReturnType<typeof describeAgent>) => status && (status.label ?? status.status);
const reports = (w: World) => describeWorld(w).reports.map(({ source, text }) => `${source}: ${text}`);

it('says the label the rule names, the call’s own text and what can be stopped, and agrees with its row', () => {
  const texts: Record<string, string> = { text: 'Two races.', error: 'It broke.' };
  const stoppable: Record<string, string> = { running: 'bg-0', mixed: 'bg-1' };
  for (const entry of matrix) {
    const name = JSON.stringify(entry);
    const inputs = caseInputs(entry);
    const call = findSubagentCall([inputs.message], 'call-1')!;
    const state = parent({ session: entry.session, pending: entry.pending ? 't-1' : undefined });
    const partLive = entry.session !== 'idle';
    const tab = describeAgent({ call, state, tasks: inputs.tasks, partLive }, inputs.live);
    expect(labelOf(tab), name).toBe(expectedLabel(entry));
    expect(tab.result, name).toBe(texts[entry.result] ?? '');

    const part = { ...call.part, status: partStatusOf(inputs.message, 0, call.part) };
    const world = { runs: sessionRuns(state), tasks: inputs.tasks, live: inputs.live };
    const row = readAgentWork(part, pendingCalls(state), partLive, world);
    expectAgreement(row.status, tab.status?.status ?? null, entry);

    const stopped = (adapterId?: string) => stoppableTask(inputs.tasks, inputs.live, adapterId)?.id;
    expect(stopped('claude'), name).toBe(inputs.live ? stoppable[entry.list] : undefined);
    expect([stopped('codex'), stopped()], name).toEqual([undefined, undefined]);
  }
});

const run = { session: 'running' };
it.each<[World, string | null]>([
  [{ ...run, list: [], acpStatus: 'pending' }, 'running'],
  [{ ...run, list: [], acpStatus: 'in_progress' }, 'running'],
  [{ ...run, list: [], acpStatus: 'completed' }, null],
  [{ ...run, list: [], acpStatus: 'failed' }, null],
  [{ ...run, list: [], acpStatus: 'in_progress', isError: true }, 'failed'],
  [{ ...run, result: '' }, null],
  // An earlier part, which the session's run is not in.
  [{ ...run, partLive: false }, null],
  [{ ...run, partLive: false, list: tasks('running') }, 'running'],
  [{ ...run, partLive: false, isError: true }, 'failed'],
  // A request of another call, of its own, and of an agent it started.
  [{ ...run, pending: 'elsewhere' }, 'running'],
  [{ ...run, pending: 'call-1' }, 'needs-you'],
  [{ ...run, pending: 't-2' }, 'needs-you'],
  [{ result: { content: 'It broke.', isError: true } }, 'failed'],
  [{ result: { content: 'It broke.', isError: false } }, null],
  [{ list: tasks('completed', 'failed', 'failed', 'stopped') }, '2 failed'],
  [{ list: tasks('completed', 'stopped', 'stopped') }, '2 stopped'],
  [{ list: tasks('completed', 'completed') }, null],
])('of %j says %s', (world, expected) => {
  expect(labelOf(describeWorld(world))).toBe(expected);
});

const REFUSED = '<tool_use_error>No such agent</tool_use_error>';
it.each<[isError: boolean, result: unknown, text: string]>([
  ...[
    'Async agent launched successfully.\nagentId: a1',
    '  The <error> tag is never closed.\n',
    REFUSED,
    ' \n',
    '',
  ].map((text): [boolean, unknown, string] => [false, text, text]),
  [false, undefined, ''],
  [false, { content: 'No errors', isError: false }, 'No errors'],
  [false, { content: '  kept\n' }, '  kept\n'],
  [false, { content: '', isError: false }, ''],
  [false, { other: 1 }, '{\n  "other": 1\n}'],
  [true, REFUSED, 'No such agent'],
  [true, '\n<tool_use_error>\n  No such agent\n</tool_use_error>\n', 'No such agent'],
  [true, '<error>No such agent</error>', 'No such agent'],
  [true, 'The <error> tag is never closed', 'The <error> tag is never closed'],
  [true, `${REFUSED} and more`, `${REFUSED} and more`],
  [true, { content: REFUSED, isError: true }, 'No such agent'],
  [true, { content: 'No such agent', isError: true }, 'No such agent'],
  [
    true,
    { content: [{ type: 'text', text: 'No such ' }, { type: 'image' }, { type: 'text', text: 'agent' }] },
    'No such agent',
  ],
  [true, { content: 'Cut short', truncated: true, fullBytes: 9 }, 'Cut short'],
  ...[
    '',
    '<tool_use_error></tool_use_error>',
    '<tool_use_error>\n</tool_use_error>',
    { content: '', isError: true },
    { content: '<tool_use_error></tool_use_error>', isError: true },
    { content: null, isError: true },
    { content: [], isError: true },
    { isError: true },
    {},
    null,
  ].map((empty): [boolean, unknown, string] => [true, empty, '']),
])(
  'with the error flag %j, unwraps %j, and reports its task under it only when nothing is left',
  (isError, result, text) => {
    const world = { result, isError, list: tasks('completed') };
    expect(describeWorld(world).result).toBe(text);
    expect(reports(world)).toEqual(text.trim() === '' ? ['Task summary: Summary 0'] : []);
    expect(describeWorld({ ...world, background: true }).result).toBe(text);
  },
);

interface Said {
  text: string;
  thread: string;
  turn?: string;
  over?: object;
}
/** A nested message whose one text part is made of the given pieces, each from a Codex turn. */
function said(...pieces: Said[]) {
  let end = 0;
  const sources = pieces.map(({ text, thread, turn = 't', over }) => ({
    startUtf16: end,
    endUtf16: (end += text.length),
    presentation: {
      turnId: JSON.stringify([thread, turn]),
      state: 'completed',
      phase: 'final_answer',
      parentToolUseId: 'call-1',
      ...over,
    },
  }));
  return {
    ...message('answers', { type: 'text', text: pieces.map(({ text }) => text).join('') }),
    metadata: { custom: { mainframe: { partSources: { 0: sources } } } },
  };
}

it('reports each task, then each child’s last answer, under a call with no text or launched in the background', () => {
  const children = [
    said({ text: 'First of a.', thread: 'a', turn: '1' }, { text: 'Of b.', thread: 'b' }),
    said({ text: 'Last of a.', thread: 'a', turn: '2' }),
    // Another agent's, a comment on the way, one cut short, one still being written.
    ...[{ parentToolUseId: 'call-2' }, { phase: 'commentary' }, { state: 'cancelled' }, { state: 'running' }].map(
      (over, index) => said({ text: 'Not it.', thread: `not-${index}`, over }),
    ),
  ];
  const answers = ['Final answer: Last of a.', 'Final answer: Of b.'];
  for (const [result, own] of Object.entries(RESULTS))
    for (const [name, list] of Object.entries(LISTS))
      for (const background of BOTH) {
        const shown = background || own.result === undefined;
        const expected = shown ? [...(list ?? []).map(({ summary }) => `Task summary: ${summary}`), ...answers] : [];
        const label = `${result}, ${name}, in the background: ${background}`;
        expect(reports({ ...own, list, background, children }), label).toEqual(expected);
      }
  // The earliest task first, and none with an empty summary.
  const list = [
    { ...tasks('completed')[0], startedAt: 3, summary: 'Third' },
    { ...tasks('failed')[0], startedAt: 1, summary: ' First ' },
    { ...tasks('completed')[0], startedAt: 2, summary: ' ' },
  ] as BackgroundTask[];
  expect(reports({ list })).toEqual(['Task summary: First', 'Task summary: Third']);
});

it('finds a call at any depth in its top-level message, as the same object until the call itself changes', () => {
  const outer = callOf('outer', step);
  const transcript = [message('m-1', { type: 'text', text: 'hello' }, callOf('read')), message('m-2', outer)];
  expect(findSubagentCall(transcript, 'outer')).toMatchObject({ messageId: 'm-2', part: { toolCallId: 'outer' } });
  const nested = findSubagentCall(transcript, 't-2');
  expect(nested).toMatchObject({ messageId: 'm-2', part: { toolCallId: 't-2' } });
  expect(nested!.ancestors!.map(({ toolCallId }) => toolCallId)).toEqual(['outer', 'inner']);
  expect(findSubagentCall(transcript, 'absent')).toBeNull();

  const found = findSubagentCall(transcript, 'outer');
  expect(findSubagentCall([...transcript, message('m-3')], 'outer')).toBe(found);
  expect(findSubagentCall([message('m-2', { ...outer })], 'outer')).not.toBe(found);
});

const at = (startedAt: number, endedAt: number | null) => ({ ...tasks('completed')[0]!, startedAt, endedAt });
it.each([
  ['its tasks, from the first start to the last end', {}, [at(5, 9), at(2, 7)], { startedAt: 2, completedAt: 9 }],
  ['its tasks, while one still runs', {}, [at(5, 9), at(2, null)], { startedAt: 2 }],
  [
    'the call it was started with',
    { timing: { startedAt: 1, completedAt: 4 } },
    null,
    { startedAt: 1, completedAt: 4 },
  ],
  [
    'nothing, for a background call that returned at once',
    { args: { run_in_background: true }, timing: { startedAt: 1, completedAt: 2 } },
    null,
    undefined,
  ],
])('takes an agent’s time from %s', (_, part, listed, timing) => {
  const call = { messageId: 'm', part: { type: 'tool-call', toolCallId: 'c', toolName: 'Task', args: {}, ...part } };
  expect(agentTiming(call as unknown as SubagentCall, listed)).toEqual(timing);
});
