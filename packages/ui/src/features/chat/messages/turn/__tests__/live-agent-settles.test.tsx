/**
 * A sub-agent card draws the steps the transcript holds (#467): one watched
 * live keeps its streamed steps when it settles and its facts arrive, so the
 * open card never turns into a history fetch. A turn row carries a card with
 * its last 3 steps; the card draws only those, live or reopened, and loads the
 * rest from its history on request. A settled card with no steps reads them
 * from its history.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { ThreadMessage } from '@assistant-ui/react';
import { AcpItemAccumulator } from '@qlan-ro/mainframe-client-core/transcript/view-model/acp-item-accumulator';
import { convertAcpItems } from '../../../view-model/convert-acp-item';
import { normalizeMessage } from '../../../view-model/aui-bridge';
import { TurnFixture, user, openAgentWork } from './fixtures';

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
  openAgentWork();
  expect(screen.getByText('Streamed step')).toBeTruthy();

  accumulator.apply(settled({ messageMeta: { subagentFacts: FACTS } }) as never);
  act(() => view.rerender(<TurnFixture rootId="live-settle" messages={messages(accumulator)} />));
  expand(screen.getAllByTestId(/^chat-work-toggle-/)[0]!.dataset.testid!);
  expand('chat-row-task-toggle');
  openAgentWork();

  expect(screen.getByText('Streamed step')).toBeTruthy();
  // The saved view would fetch the child's page (here, with no daemon, it says it could not).
  expect(screen.queryByText(/sub-agent history/)).toBeNull();
  expect(loadSubagentPage).not.toHaveBeenCalled();
});

const stepOf = (n: number) => ({
  ...step,
  messageId: `step-${n}`,
  content: [{ type: 'text', text: `Step ${n}` }],
});
const flagged = { ...launch, _meta: { [META]: { ...launch._meta[META], subagentEarlierSteps: true } } };

it('draws only the last 3 steps of a card whose row left earlier ones out, and loads the rest on request', () => {
  const accumulator = new AcpItemAccumulator();
  for (const update of [flagged, ...[1, 2, 3, 4, 5].map(stepOf)]) accumulator.apply(update as never);
  render(<TurnFixture rootId="earlier" messages={messages(accumulator)} />);
  expand(screen.getAllByTestId(/^chat-work-toggle-/)[0]!.dataset.testid!);
  expand('chat-row-task-toggle');
  openAgentWork();

  expect(screen.queryByText('Step 2')).toBeNull();
  expect(['Step 3', 'Step 4', 'Step 5'].map((text) => Boolean(screen.queryByText(text)))).toEqual([true, true, true]);
  expect(screen.queryByText(/sub-agent history/)).toBeNull();

  // The saved view takes over (here, with no daemon, it says it could not load).
  fireEvent.click(screen.getByTestId('chat-agent-earlier-steps-task'));
  expect(screen.getByText(/Could not load sub-agent history/)).toBeTruthy();
});

it('reads a settled card’s steps from its history when the transcript holds none', () => {
  const accumulator = new AcpItemAccumulator();
  accumulator.prepend([{ ...launch, ...settled({ created: true, messageMeta: { subagentFacts: FACTS } }) }] as never);
  render(<TurnFixture rootId="saved" messages={messages(accumulator)} />);
  expand(screen.getAllByTestId(/^chat-work-toggle-/)[0]!.dataset.testid!);
  expand('chat-row-task-toggle');

  expect(screen.getByText(/Could not load sub-agent history/)).toBeTruthy();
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
