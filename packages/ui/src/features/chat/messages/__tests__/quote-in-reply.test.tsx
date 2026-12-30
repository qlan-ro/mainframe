import { NativeMessageActions } from '../native-message-actions';
/** "Quote in reply" (C14): the whole message, as a block that says where it is from. */
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { draftItemsOf, useDraftContent } from '../../composer/draft-content/draft-content-store';
import { quoteSource, selectedMessageId } from '../../thread/quote-source';
import {
  TurnFixture,
  assistant,
  bash,
  prompt,
  stamps,
  text,
  tool,
  user,
  openAgentWork,
} from '../turn/__tests__/fixtures';

vi.mock('../AssistantForkAction', () => ({ AssistantForkAction: () => null }));
vi.mock('../../runtime/use-active-thread-id', () => ({ useActiveThreadId: () => 'thread-1' }));
vi.mock('@/lib/api/background-tasks', () => ({
  listBackgroundTasks: vi.fn().mockResolvedValue([]),
  readBackgroundTaskOutput: vi.fn(),
}));

const messages = [
  prompt('What broke?', 'u1'),
  assistant([bash('b', 'ls'), text('Let me look.')], 'a1', { stamps: stamps('u1', ['work', 'work']) }),
  assistant([bash('c', 'pwd'), text('The reset broke.')], 'a2', { stamps: stamps('u1', ['work', 'answer']) }),
];
const lastQuote = () =>
  draftItemsOf('thread-1')
    .flatMap((item) => (item.kind === 'quote' ? [item] : []))
    .slice(-1)[0];

beforeEach(() => useDraftContent.setState({ byThread: {} }));

async function quote(index: number): Promise<void> {
  fireEvent.keyDown(screen.getAllByTestId('chat-message-more')[index]!, { key: 'Enter' });
  await userEvent.click(await screen.findByTestId('chat-message-quote'));
}

it('quotes the turn’s whole answer or the viewer’s own message, and says which', async () => {
  render(<TurnFixture rootId="quote" messages={messages} />);
  await quote(1);
  expect(lastQuote()).toMatchObject({ quote: 'The reset broke.', source: quoteSource(messages[2]!) });
  expect(lastQuote()?.source).toMatch(/^From the reply.*\d/);
  await quote(0);
  expect(lastQuote()).toMatchObject({ quote: 'What broke?', source: quoteSource(messages[0]!) });
  expect(lastQuote()?.source).toMatch(/^From your message/);
});

/** The message a selection that starts in `node` is in, as the toolbar finds it. */
const sourceOf = (node: Node | null) => {
  const id = selectedMessageId({ anchorNode: node } as Selection);
  return messages.concat(nested).find((message) => message.id === id)?.id;
};
const inner = assistant([bash('i', 'git diff'), text('Nothing else.')], 'inner');
const nested = [
  user('Go', 'n1'),
  assistant(
    [
      tool({
        toolCallId: 'agent',
        toolName: 'Task',
        args: { subagent_type: 'reviewer', prompt: 'Look' },
        result: 'Done.',
        messages: [user('Look', 'p'), inner],
      }),
      text('All of it.'),
    ],
    'n2',
  ),
];

it('a selection in the folded part of a turn is of the message its step is in', () => {
  render(<TurnFixture rootId="quote-folded" messages={messages} />);
  expect(sourceOf(screen.getByText('The reset broke.').firstChild)).toBe('a2');
  expect(screen.queryByText('Let me look.')).toBeNull();
  fireEvent.click(screen.getByTestId(/^chat-work-toggle-/));
  expect(sourceOf(screen.getByText('Let me look.').firstChild)).toBe('a1');
  expect(sourceOf(screen.getByTestId('chat-row-c'))).toBe('a2');
  // The turn's own row says which message it opens.
  expect(sourceOf(screen.getByTestId(/^chat-work-header-/))).toBe('a1');
});

it('a selection in an agent’s step or prompt is of the message that started it', () => {
  render(<TurnFixture rootId="quote-agent" messages={nested} />);
  fireEvent.click(screen.getByTestId(/^chat-work-toggle-/));
  fireEvent.click(screen.getByTestId('chat-row-agent-toggle'));
  openAgentWork();
  expect(sourceOf(screen.getByTestId('chat-row-i'))).toBe('n2');
  expect(sourceOf(screen.getByTestId('chat-agent-prompt'))).toBe('n2');
  expect(sourceOf(screen.getByTestId('chat-agent-result'))).toBe('n2');
});

it('quotes a single numbered point with the keyboard', async () => {
  render(
    <TurnFixture
      rootId="points"
      messages={[
        prompt('Choices?', 'u1'),
        assistant([text('1. First\n2. **Second** option')], 'a1', { stamps: stamps('u1', ['answer']) }),
      ]}
    />,
  );
  const [first, second] = screen.getAllByTestId('chat-quote-list-item');
  first!.focus();
  await userEvent.keyboard('{ArrowDown}{Enter}');
  expect(second).toHaveFocus();
  expect(lastQuote()?.quote).toBe('Second option');
});

it('keeps the focused point in place while its tooltip opens, and quotes only the point of a nested list', async () => {
  const reply = assistant([text('1. Outer\n   1. Inner\n2. Last')], 'a1', { stamps: stamps('u1', ['answer']) });
  render(<TurnFixture rootId="nested-points" messages={[prompt('Choices?', 'u1'), reply]} />);
  const inner = screen.getAllByTestId('chat-quote-list-item').find((b) => b.parentElement!.textContent === 'Inner')!;
  act(() => inner.focus());
  expect(await screen.findByRole('tooltip')).toHaveTextContent('Quote in reply');
  expect(inner).toHaveFocus();
  await userEvent.keyboard('{Enter}');
  expect(lastQuote()).toMatchObject({ quote: 'Inner', source: quoteSource(reply) });
  expect(screen.queryByRole('tooltip')).toBeNull();
  const last = screen.getAllByTestId('chat-quote-list-item').pop()!;
  await userEvent.hover(last);
  expect(await screen.findByRole('tooltip')).toHaveTextContent('Quote in reply');
  fireEvent.click(last);
  expect(lastQuote()?.quote).toBe('Last');
});

it('reveals earlier actions on tap while keeping the last answer actions available', () => {
  render(
    <NativeMessageActions.Provider value={vi.fn()}>
      <TurnFixture rootId="touch" messages={messages} />
    </NativeMessageActions.Provider>,
  );
  const [promptActions, replyActions] = screen.getAllByTestId('chat-message-footer');
  expect(promptActions).toHaveAttribute('data-expanded', 'false');
  expect(replyActions).toHaveAttribute('data-expanded', 'true');
  fireEvent.click(screen.getByText('What broke?'));
  expect(promptActions).toHaveAttribute('data-expanded', 'true');
  fireEvent.click(screen.getByText('What broke?'));
  expect(promptActions).toHaveAttribute('data-expanded', 'false');
});
