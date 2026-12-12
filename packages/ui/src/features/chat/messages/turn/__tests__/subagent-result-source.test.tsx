/**
 * Which transcript "Show full output" reads inside a saved sub-agent: rows from
 * the child's page read the child, while the Agent call's own result, and steps
 * an older parent kept inline, read wherever the call itself lives.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { ThreadMessage, ToolCallMessagePart } from '@assistant-ui/react';
import { TurnFixture, assistant, chatWork, openAgentWork, prompt as asked, stamps, text, tool, user } from './fixtures';
import { historyKey, releaseSubagentHistory, useSubagentHistoryStore } from '../subagent-history-store';

vi.mock('../../AssistantForkAction', () => ({ AssistantForkAction: () => null }));
vi.mock('@/lib/api/background-tasks', () => ({
  listBackgroundTasks: vi.fn().mockResolvedValue([]),
  readBackgroundTaskOutput: vi.fn().mockResolvedValue(''),
}));
vi.mock('../../../tools/chat-tool-context', async (original) => ({
  ...(await original<object>()),
  useChatId: () => 'chat-fixture',
}));
vi.mock('../../../tools/ToolResultExpand', () => ({
  ToolResultExpand: ({ toolUseId, agentId }: { toolUseId: string; agentId?: string }) => (
    <div data-testid={`expand-${toolUseId}`}>{agentId ?? 'own'}</div>
  ),
}));

const CHAT = 'chat-fixture';
const cut = { content: 'first lines', truncated: true, fullBytes: 90_000 };

const read = (toolCallId: string) => tool({ toolCallId, result: cut as never });
const agent = (toolCallId: string, nativeAgentId: string, fact: object = {}): ToolCallMessagePart =>
  tool({
    toolCallId,
    toolName: 'Task',
    args: { description: `Run ${nativeAgentId}`, prompt: 'Go' },
    argsText: '',
    result: cut as never,
    providerMetadata: {
      mainframe: { acpStatus: 'completed', subagentFact: { status: 'completed', nativeAgentId, ...fact } },
    },
  });

/** A page the store already holds, as if the child's transcript had been read. */
function loaded(toolCallId: string, messages: readonly ThreadMessage[], before?: string) {
  const entries = new Map(useSubagentHistoryStore.getState().entries);
  entries.set(historyKey(CHAT, toolCallId), { messages, loading: false, before } as never);
  useSubagentHistoryStore.setState({ entries });
}

const open = (id: string) => {
  // A finished agent's steps fold into its own record.
  openAgentWork();
  const toggle = screen.getByTestId(`chat-row-${id}-toggle`);
  if (toggle.getAttribute('aria-expanded') === 'false') fireEvent.click(toggle);
};
const source = (toolCallId: string) => screen.getByTestId(`expand-${toolCallId}`).textContent;
const report = () => screen.queryByTestId('chat-agent-result')?.textContent;

let roots = 0;
function show(parent: ToolCallMessagePart, followups: ThreadMessage[] = []) {
  const messages = [user('Hi'), assistant([parent], 'parent-m'), ...followups];
  render(<TurnFixture rootId={`source-${++roots}`} messages={messages} />);
  const header = chatWork()[0]!;
  if (header.getAttribute('aria-expanded') === 'false') fireEvent.click(header);
  open(parent.toolCallId);
}

beforeEach(() => releaseSubagentHistory(CHAT));

it("reads a child's rows, a nested Agent call's result among them, from the child, and its own from the chat", () => {
  loaded('outer', [assistant([agent('inner', 'helper')], 'child-m')]);
  loaded('inner', [assistant([read('inner-read')], 'inner-m')]);
  show(agent('outer', 'worker'));
  open('inner');
  open('inner-read');
  expect(['inner-read', 'inner', 'outer'].map(source)).toEqual(['helper', 'worker', 'own']);
});

it('reads steps an older parent kept inline from the chat, before any child page arrives', () => {
  // No daemon here, so the child's page is never requested and the inline steps stay.
  show({ ...agent('outer', 'worker'), messages: [assistant([read('inline-read')], 'inline-m')] });
  open('inline-read');
  expect(['inline-read', 'outer'].map(source)).toEqual(['own', 'own']);
});

it.each([
  ['the final answer, its opening prompt on an older page', {}, 'ResultFinal report'],
  ['the saved report', { summary: 'Saved report', source: 'tail', hasResume: false }, 'ResultSaved report'],
  [
    'its round’s saved report',
    { summary: 'Saved report', source: 'notification', hasResume: true },
    'ResultSaved report',
  ],
  [
    'none, where a later round may have saved it',
    { summary: 'Saved report', source: 'tail', hasResume: true },
    undefined,
  ],
])('shows %s for an agent whose call kept no result', (_what, fact, expected) => {
  loaded('outer', [assistant([text('Final report')], 'final-answer', { stamps: stamps('go', ['answer']) })], 'older');
  show({ ...agent('outer', 'worker', fact), result: undefined });
  expect(report()).toBe(expected);
});

const resumeResult = JSON.stringify({ success: true, resumedAgentId: 'worker' });

it.each([
  ['original', 'Go', 'ResultOriginal report'],
  ['resume-one', 'Check the first change', 'ResultFirst resume report'],
  ['resume-two', 'Check the second change', 'ResultSecond resume report'],
  ['resume-unknown', 'Missing prompt', undefined],
])('shows only the report for %s', (id, prompt, expected) => {
  // The child's page, stamped as one transcript of its own: each resumed round starts at its prompt.
  const round = (turn: string, question: string, answer: string) => [
    asked(question, turn),
    assistant([text(answer)], `${turn}-answer`, { stamps: stamps(turn, ['answer']) }),
  ];
  loaded(id, [
    ...round('go', 'Go', 'Original report'),
    ...round('first', 'Check the first change', 'First resume report'),
    ...round('second', 'Check the second change', 'Second resume report'),
  ]);
  const call = agent(id, 'worker');
  if (id === 'original') {
    const resumed = tool({ toolCallId: 'resume', toolName: 'Task', result: resumeResult });
    show({ ...call, args: { prompt }, result: undefined }, [assistant([resumed], 'resume-m')]);
  } else show({ ...call, args: { message: prompt }, result: resumeResult });
  expect(report()).toBe(expected);
});
