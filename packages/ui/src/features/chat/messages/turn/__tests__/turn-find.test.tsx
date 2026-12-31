/** Find reaches what the transcript folds or draws elsewhere. */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ThreadMessage } from '@assistant-ui/react';
import { useUiPrefs } from '@/store/ui-prefs';
import { buildChatExtras } from '../../../runtime/chat-extras';
import { createChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import type { AcpChatController } from '../../../controller/acp-chat-controller';
import { DaemonFind } from '../../../find/DaemonFind';
import { FindBar } from '../../../find/FindBar';
import { useFindInChatStore } from '../../../find/find-in-chat-store';
import { BotLookProvider } from '../../bot/bot-look';
import { TurnFixture, assistant, bash, plainList, prompt, stamp, stamps, system, text, tool, user } from './fixtures';

vi.mock('../../AssistantForkAction', () => ({ AssistantForkAction: () => null }));
vi.mock('@/lib/api/background-tasks', () => ({
  listBackgroundTasks: vi.fn().mockResolvedValue([]),
  readBackgroundTaskOutput: vi.fn().mockResolvedValue(''),
}));
// The task's own chat has no daemon here; its row and its Result are the real ones.
vi.mock('../../../orchestration/TaskChatSteps', async () => {
  const { AgentSteps } = await import('../AgentSteps');
  return {
    RunningTaskPreview: () => null,
    TaskChatSteps: ({ chatId, ...props }: Record<string, unknown> & { chatId: string }) => (
      <AgentSteps {...(props as unknown as Parameters<typeof AgentSteps>[0])} chatId={chatId} messages={[]} />
    ),
  };
});

let roots = 0;
beforeEach(() => {
  roots++;
  useUiPrefs.setState({ finishedWork: 'fold' });
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => act(() => useFindInChatStore.getState().close()));

/** Opens Find on a query whose one match the daemon places in `containerId`: not shown until it is stepped to. */
async function find(messages: readonly ThreadMessage[], query: string, containerId: string, bot?: string) {
  useFindInChatStore.getState().open();
  useFindInChatStore.getState().setQuery(query);
  const loadEarlier = vi.fn().mockResolvedValue(true);
  const searchHistory = vi.fn().mockResolvedValue({
    total: 1,
    matches: [{ containerId, itemId: `${containerId}-item`, occurrence: 0, role: 'assistant' }],
  });
  const extras = buildChatExtras(
    { canSearchHistory: true, searchHistory, loadEarlier } as unknown as AcpChatController,
    31415,
    createChatThreadState('chat-fixture'),
  );
  // Find searches the chat column's transcript (#439).
  render(
    <div data-chat-column>
      <div data-mf-chat-thread data-mf-chat-id="chat-fixture">
        <BotLookProvider chatId="chat-fixture" name={bot}>
          <TurnFixture
            rootId={`find-${roots}`}
            messages={messages}
            extras={extras}
            scroll={bot ? plainList() : undefined}
          >
            <FindBar />
            <DaemonFind />
          </TurnFixture>
        </BotLookProvider>
      </div>
    </div>,
  );
  await waitFor(() => expect(useFindInChatStore.getState().serverTotal).toBe(1));
  if (!bot) expect(toggle()).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByText(new RegExp(query))).toBeNull();
  fireEvent.click(screen.getByTestId('thread-find-next'));
  // A line that quotes the text can go away as its row opens.
  await waitFor(() => expect(screen.getByText(new RegExp(query))).toBeVisible());
  expect(loadEarlier).toHaveBeenCalledWith(`${containerId}-item`);
}
const toggle = () => screen.getByTestId(/^chat-work-toggle-/);

it('opens a folded turn on the step that matches', async () => {
  const messages = [user('Hi'), assistant([text('Hidden work'), bash('b', 'ls'), text('Done')], 'work')];
  await find(messages, 'Hidden work', 'work');
  await waitFor(() => expect(toggle()).toHaveAttribute('aria-expanded', 'true'));
});

const card = (taskId: string, toolCallId: string) =>
  tool({
    toolCallId,
    toolName: 'mcp__mainframe__delegate_task',
    args: { task: `Review ${taskId}` },
    result: JSON.stringify({ taskId, childChatId: `kid-${taskId}`, status: 'running' }),
  });
const came = (taskId: string, body: string) =>
  `<mainframe-task-result task="${taskId}" chat="kid-${taskId}" status="completed">\n${body}\n</mainframe-task-result>`;

it('shows a match in a delivered result in its task’s row', async () => {
  const messages = [
    user('Hi'),
    assistant([card('one', 'call-one'), card('two', 'call-two'), text('Started')], 'a1'),
    prompt(`${came('one', 'All quiet')}\n${came('two', 'Needle found')}`, 'results', {
      turn: 'hi',
      part: 1,
      absorbedBy: ['call-one', 'call-two'],
    }),
    assistant([text('Both are back')], 'a2'),
  ];
  await find(messages, 'Needle found', 'results');
  const row = document.querySelector<HTMLElement>('[data-activity-id="call-two"]')!;
  await waitFor(() => expect(row).toHaveAttribute('data-activity-flash'));
  // Of the two results in the message, only the one that matches is opened and marked.
  expect(row.style.outline).not.toBe('');
  expect(document.querySelector('[data-activity-id="call-one"] [aria-expanded]')).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  await waitFor(() => expect(useFindInChatStore.getState().loading).toBe(false));
  expect(useFindInChatStore.getState().error).toBeNull();
  // It stays on the row: the message itself draws nothing to go to.
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const absorbed = screen.getByTestId('chat-absorbed-message');
  const shown = vi.mocked(Element.prototype.scrollIntoView).mock.instances as unknown as Element[];
  expect(shown.some((element) => element === absorbed || element.contains(absorbed))).toBe(false);
  expect(toggle()).toHaveAttribute('aria-expanded', 'true');
});

it('shows a match in a skill’s text in its marker', async () => {
  const messages = [
    user('Hi'),
    assistant([tool({ toolCallId: 'sk', toolName: 'Skill', args: { skill: 'design' }, result: 'ok' })], 'a1'),
    system('loaded', {
      skillLoaded: { skillName: 'design', path: '/s', content: 'Needle rule' },
      turn: stamp('hi', 'marker', { absorbedBy: ['sk'] }),
    }),
    assistant([text('Done')], 'a2'),
  ];
  await find(messages, 'Needle rule', 'loaded');
  expect(screen.getByTestId('chat-skill-content')).toHaveTextContent('Needle rule');
});

it.each([
  ['a message the answers leave out', ['Needle in a remark'], ['Two things.']],
  ['the message of the answer', [], ['Needle in a remark', 'Two things.']],
])('shows a match in a bot’s remark, in %s', async (_where, before, last) => {
  const words = (value: string, itemId: string) => ({
    ...text(value),
    providerMetadata: { mainframe: { itemId } },
  });
  const facts = { facts: { end: 'finished' } } as const;
  const holder = before.length ? 'steps' : 'answer';
  const messages = [
    prompt('Hi', 'q'),
    ...(before.length
      ? [
          assistant([words(before[0]!, 'steps-item'), bash('b', 'ls')], 'steps', {
            stamps: stamps('q', ['work', 'work']),
          }),
        ]
      : []),
    assistant(
      last.map((value, index) => words(value, index === last.length - 1 ? 'the-answer' : 'answer-item')),
      'answer',
      { stamps: stamps('q', last.length > 1 ? ['work', 'answer'] : ['answer'], facts) },
    ),
  ];
  await find(messages, 'Needle in a remark', holder, 'Coordinator');
  expect(screen.getByText('Two things.')).toBeVisible();
});
