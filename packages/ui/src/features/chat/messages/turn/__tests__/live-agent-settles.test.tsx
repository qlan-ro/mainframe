/**
 * An agent the reader watched run keeps its streamed steps when it settles:
 * the facts the daemon stamps on its call then (#467) are held back, so the
 * open card never turns into a history fetch.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { ThreadMessage } from '@assistant-ui/react';
import { AcpItemAccumulator } from '../../../view-model/acp-item-accumulator';
import { convertAcpItems } from '../../../view-model/convert-acp-item';
import { normalizeMessage } from '../../../view-model/aui-bridge';
import { TurnFixture, user } from './fixtures';

const loadSubagentPage = vi.hoisted(() => vi.fn());
vi.mock('../subagent-history-store', async (original) => ({
  ...(await original<object>()),
  loadSubagentPage,
}));
vi.mock('../../AssistantForkAction', () => ({ AssistantForkAction: () => null }));
vi.mock('@/lib/api/background-tasks', () => ({
  listBackgroundTasks: vi.fn().mockResolvedValue([]),
  readBackgroundTaskOutput: vi.fn().mockResolvedValue(''),
}));

const META = '_mainframe.dev';
const FACTS = { task: { status: 'completed', nativeAgentId: 'worker', durationMs: 900, source: 'result' } };

const launch = {
  sessionUpdate: 'tool_call_update',
  toolCallId: 'task',
  title: 'Agent',
  status: 'in_progress',
  rawInput: { description: 'Survey', prompt: 'Go' },
  _meta: { [META]: { created: true, subagent: true, containerId: 'parent' } },
};
const step = {
  sessionUpdate: 'agent_message',
  messageId: 'step',
  content: [{ type: 'text', text: 'Streamed step' }],
  _meta: { [META]: { created: true, parentToolCallId: 'task' } },
};
const settled = (meta: object) => ({
  sessionUpdate: 'tool_call_update',
  toolCallId: 'task',
  status: 'completed',
  rawOutput: 'Agent done',
  content: [{ type: 'content', content: { type: 'text', text: 'Agent done' } }],
  _meta: { [META]: { subagent: true, containerId: 'parent', ...meta } },
});

const messages = (accumulator: AcpItemAccumulator): ThreadMessage[] => [
  user('Hi'),
  ...convertAcpItems(accumulator.itemsInOrder, () => new Date(0)).map(
    (like) => normalizeMessage(like) as unknown as ThreadMessage,
  ),
];

const expand = (id: string) => {
  const toggle = screen.queryByTestId(id);
  if (toggle?.getAttribute('aria-expanded') === 'false') fireEvent.click(toggle);
};

beforeEach(() => loadSubagentPage.mockClear());

it('keeps the streamed steps of an expanded agent that settles live, without a history fetch', () => {
  const accumulator = new AcpItemAccumulator();
  for (const update of [launch, step]) accumulator.apply(update as never);
  const view = render(<TurnFixture rootId="live-settle" messages={messages(accumulator)} />);
  expand(screen.getAllByTestId(/^chat-work-toggle-/)[0]!.dataset.testid!);
  expand('chat-row-task-toggle');
  expect(screen.getByText('Streamed step')).toBeTruthy();

  accumulator.apply(settled({ messageMeta: { subagentFacts: FACTS } }) as never);
  act(() => view.rerender(<TurnFixture rootId="live-settle" messages={messages(accumulator)} />));
  expand(screen.getAllByTestId(/^chat-work-toggle-/)[0]!.dataset.testid!);
  expand('chat-row-task-toggle');

  expect(screen.getByText('Streamed step')).toBeTruthy();
  // The saved view would fetch the child's page (here, with no daemon, it says it could not).
  expect(screen.queryByText(/sub-agent history/)).toBeNull();
  expect(loadSubagentPage).not.toHaveBeenCalled();
});

it('still shows the facts of a call a replay brings with them', () => {
  const accumulator = new AcpItemAccumulator();
  accumulator.prepend([{ ...launch, ...settled({ created: true, messageMeta: { subagentFacts: FACTS } }) }] as never);
  const [message] = convertAcpItems(accumulator.itemsInOrder, () => new Date(0)).map(normalizeMessage);
  const call = message!.content.find((part) => part.type === 'tool-call');
  expect((call?.providerMetadata as { mainframe?: { subagentFact?: unknown } }).mainframe?.subagentFact).toMatchObject({
    status: 'completed',
    nativeAgentId: 'worker',
  });
});
