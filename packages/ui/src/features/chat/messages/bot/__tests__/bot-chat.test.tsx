/** What a chat with a bot shows of its turns. */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ThreadMessage } from '@assistant-ui/react';
import { afterEach, expect, it } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { assistant, bash, prompt, running, stamps, text, TurnFixture } from '../../turn/__tests__/fixtures';
import { BotLookProvider, StepsBar, useStepsViews } from '../bot-look';

afterEach(() => useStepsViews.setState({ chats: new Set() }));

let roots = 0;
function show(messages: ThreadMessage[], isRunning = false) {
  render(
    <TooltipProvider>
      <BotLookProvider chatId="c" name="Atlas">
        <StepsBar />
        <TurnFixture rootId={`bot-${++roots}`} messages={messages} isRunning={isRunning} />
      </BotLookProvider>
    </TooltipProvider>,
  );
}

const asked = prompt('Is the test fixed?', 'q');
const worked = assistant([text('Let me look.'), bash('b1', 'gh run list'), text('Not yet.')], 'a', {
  stamps: stamps('q', ['work', 'work', 'answer'], { facts: { durationMs: 14_000, end: 'finished' } }),
});

it('shows the answer alone, and every step one press away', async () => {
  const user = userEvent.setup();
  show([asked, worked]);
  expect(screen.getByText('Not yet.')).toBeVisible();
  expect(screen.queryByText('Let me look.')).toBeNull();
  expect(screen.queryByTestId('chat-row-b1')).toBeNull();

  await user.click(screen.getByRole('button', { name: 'See 1 step' }));
  expect(screen.getByText('Let me look.')).toBeVisible();

  await user.click(screen.getByRole('button', { name: 'Back to the answers' }));
  expect(screen.queryByText('Let me look.')).toBeNull();
});

it('keeps a turn that was stopped before its answer in sight, with its steps', () => {
  const stopped = assistant([bash('b2', 'gh run list')], 'a', {
    stamps: stamps('q', ['work'], { facts: { end: 'stopped' } }),
  });
  show([asked, stopped]);
  expect(screen.getByTestId('bot-turn-end')).toHaveTextContent('Stopped');
  expect(screen.getByRole('button', { name: 'See 1 step' })).toBeInTheDocument();
});

it('shows a session the bot started, and one that could not start', () => {
  const delegate = (id: string, title: string, more: object) =>
    ({ ...bash(id, ''), toolName: 'mcp__mainframe__delegate_task', args: { title, task: 'x' }, ...more }) as never;
  const result = JSON.stringify({ taskId: 't', childChatId: 'k', title: 'Write the guide', status: 'completed' });
  const started = assistant(
    [
      delegate('d1', 'Write the guide', { result }),
      delegate('d2', 'Fix the test', { result: 'No slot', isError: true }),
      text('Done.'),
    ],
    'a',
    { stamps: stamps('q', ['work', 'work', 'answer'], { facts: { end: 'finished' } }) },
  );
  show([asked, started]);
  expect(screen.getByRole('button', { name: /Write the guide\s*Done/ })).toBeEnabled();
  expect(screen.getByTestId('bot-session-d2')).toHaveTextContent('Couldn’t start');
});

it('holds a remark back while the bot works', () => {
  show(
    [
      asked,
      assistant([text('Let me look.'), bash('b3', 'gh run list', running)], 'a', {
        running: true,
        stamps: stamps('q', ['work', 'work']),
      }),
    ],
    true,
  );
  expect(screen.queryByTestId('bot-answer')).toBeNull();
});
