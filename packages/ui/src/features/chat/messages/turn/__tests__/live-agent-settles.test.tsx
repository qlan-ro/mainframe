/**
 * A sub-agent card draws the steps the transcript holds (#467): one watched live keeps its streamed steps when it
 * settles and its facts arrive, so the open card never turns into a history fetch. A turn row carries a card with its
 * last 3 steps; the card loads the rest from its history on request, as a settled card with no steps does.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { ThreadMessage } from '@assistant-ui/react';
import { AcpItemAccumulator } from '@qlan-ro/mainframe-client-core/transcript/view-model/acp-item-accumulator';
import { convertAcpItems } from '../../../view-model/convert-acp-item';
import { normalizeMessage } from '../../../view-model/aui-bridge';
import { TurnFixture, chatWork, openAgentWork, user } from './fixtures';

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
const launch = (meta: object = {}) => ({
  sessionUpdate: 'tool_call_update',
  toolCallId: 'task',
  title: 'Agent',
  status: 'in_progress',
  rawInput: { description: 'Survey', prompt: 'Go' },
  _meta: { [META]: { created: true, subagent: true, containerId: 'parent', ...meta } },
});
const step = (n: number) => ({
  sessionUpdate: 'agent_message',
  messageId: `step-${n}`,
  content: [{ type: 'text', text: `Step ${n}` }],
  _meta: { [META]: { created: true, parentToolCallId: 'task' } },
});
const FACTS = { task: { status: 'completed', nativeAgentId: 'worker', durationMs: 900, source: 'result' } };
const settled = (meta: object = {}) => ({
  sessionUpdate: 'tool_call_update',
  toolCallId: 'task',
  status: 'completed',
  rawOutput: 'Agent done',
  content: [{ type: 'content', content: { type: 'text', text: 'Agent done' } }],
  _meta: { [META]: { subagent: true, containerId: 'parent', messageMeta: { subagentFacts: FACTS }, ...meta } },
});

const converted = (accumulator: AcpItemAccumulator) =>
  convertAcpItems(accumulator.itemsInOrder, () => new Date(0)).map(
    (like) => normalizeMessage(like) as unknown as ThreadMessage,
  );
function show(accumulator: AcpItemAccumulator, rootId: string) {
  const transcript = () => <TurnFixture rootId={rootId} messages={[user('Hi'), ...converted(accumulator)]} />;
  const view = render(transcript());
  return () => view.rerender(transcript());
}
/** Opens the turn, the agent's row and the agent's own record, whichever are folded. */
function openAll() {
  for (const toggle of [() => chatWork()[0]!, () => screen.getByTestId('chat-row-task-toggle')]) {
    if (toggle().getAttribute('aria-expanded') === 'false') fireEvent.click(toggle());
  }
  openAgentWork();
}
const steps = () => screen.queryAllByText(/^Step \d$/).map((element) => element.textContent);

beforeEach(() => loadSubagentPage.mockClear());

it('keeps the streamed steps of an expanded agent that settles live, without a history fetch', () => {
  const accumulator = new AcpItemAccumulator();
  for (const update of [launch(), step(1)]) accumulator.apply(update as never);
  const update = show(accumulator, 'live-settle');
  openAll();
  expect(steps()).toEqual(['Step 1']);

  accumulator.apply(settled() as never);
  update();
  openAll();
  expect(steps()).toEqual(['Step 1']);
  // The saved view would fetch the child's page (here, with no daemon, it says it could not).
  expect(screen.queryByText(/sub-agent’s steps/)).toBeNull();
  expect(loadSubagentPage).not.toHaveBeenCalled();
});

it('draws only the last 3 steps of a card whose row left earlier ones out, and loads the rest on request', () => {
  const accumulator = new AcpItemAccumulator();
  for (const update of [launch({ subagentEarlierSteps: true }), ...[1, 2, 3, 4, 5].map(step)])
    accumulator.apply(update as never);
  show(accumulator, 'earlier');
  openAll();
  expect(steps()).toEqual(['Step 3', 'Step 4', 'Step 5']);
  expect(screen.queryByText(/sub-agent’s steps/)).toBeNull();

  // The saved view takes over (here, with no daemon, it says it could not load).
  fireEvent.click(screen.getByTestId('chat-agent-earlier-steps-task'));
  expect(screen.getByText('Couldn’t load the sub-agent’s steps')).toBeVisible();
});

it('keeps the facts a replay brings, and reads the card’s steps from its history when the transcript holds none', () => {
  const accumulator = new AcpItemAccumulator();
  accumulator.prepend([{ ...launch(), ...settled({ created: true }) }] as never);
  const call = converted(accumulator)[0]!.content.find((part) => part.type === 'tool-call');
  expect(call?.providerMetadata).toMatchObject({
    mainframe: { subagentFact: { status: 'completed', nativeAgentId: 'worker' } },
  });
  show(accumulator, 'saved');
  openAll();
  expect(screen.getByText('Couldn’t load the sub-agent’s steps')).toBeVisible();
});
