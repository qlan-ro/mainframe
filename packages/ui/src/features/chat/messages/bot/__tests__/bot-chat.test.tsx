/** What a chat with a bot shows of its turns. */
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ThreadMessage } from '@assistant-ui/react';
import { afterEach, expect, it, vi } from 'vitest';
import { createChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { TooltipProvider } from '@/components/ui/tooltip';
import { assistant, bash, plainList, prompt, running, stamps, text, TurnFixture } from '../../turn/__tests__/fixtures';
import type { AcpChatController } from '../../../controller/acp-chat-controller';
import { buildChatExtras } from '../../../runtime/chat-extras';
import { DelegatedGateSessions } from '../../../gates/delegated-gate-sessions';
import { GateSlot } from '../../../gates/GateSlot';
import { TranscriptScrollToBottom } from '../../../thread/TranscriptScrollToBottom';
import { BotLookProvider, StepsBar, useStepsViews } from '../bot-look';

afterEach(() => useStepsViews.setState({ chats: new Map() }));

let roots = 0;
function show(messages: ThreadMessage[], isRunning = false) {
  render(
    <TooltipProvider>
      <BotLookProvider chatId="c" name="Coordinator">
        <StepsBar />
        <TurnFixture rootId={`bot-${++roots}`} messages={messages} isRunning={isRunning} scroll={plainList()} />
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
  // This chat has no row to go to, as a teammate's bot has none: the keyboard gets the way back.
  const back = screen.getByRole('button', { name: 'Back to the answers' });
  await waitFor(() => expect(back).toHaveFocus());

  await user.keyboard('{Enter}');
  expect(screen.queryByText('Let me look.')).toBeNull();
  await waitFor(() => expect(screen.getByRole('button', { name: 'See 1 step' })).toHaveFocus());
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

it('says on the phone how a started session stands, after the turn that started it', () => {
  const child = { id: 'k', title: 'Write the guide', custom: { isRunning: true, delegation: { status: 'running' } } };
  const result = JSON.stringify({ taskId: 't', childChatId: 'k', title: 'Write the guide', status: 'running' });
  const launch = { ...bash('d3', ''), toolName: 'mcp__mainframe__delegate_task', args: { task: 'x' }, result } as never;
  const ended = stamps('q', ['work', 'answer'], { facts: { end: 'finished' } });
  render(
    <DelegatedGateSessions.Provider value={{ chatId: 'c', items: [child as never] }}>
      <TooltipProvider>
        <BotLookProvider chatId="c" name="Coordinator">
          <TurnFixture
            rootId="bot-phone"
            messages={[asked, assistant([launch, text('Started.')], 'a', { stamps: ended })]}
            scroll={plainList()}
          />
        </BotLookProvider>
      </TooltipProvider>
    </DelegatedGateSessions.Provider>,
  );
  expect(screen.getByTestId('bot-session-d3')).toHaveTextContent('Working');
});

it('holds a remark back while the bot works, and does not read it out as it grows', () => {
  show(
    [
      asked,
      assistant([bash('b3', 'gh run list'), text('Let me look.')], 'a', {
        running: true,
        stamps: stamps('q', ['work', 'work']),
      }),
    ],
    true,
  );
  expect(screen.queryByTestId('bot-answer')).toBeNull();
  const heard = screen.getAllByRole('status').map((status) => status.textContent);
  expect(heard).toContain('Thinking');
  expect(heard.join()).not.toContain('Let me look.');
});

it('keeps a finished answer in sight when a notification wakes the bot, and names each step it takes next', () => {
  const rootId = `bot-${++roots}`;
  // The daemon reads no end of a turn that a typed prompt began.
  const answered = assistant([bash('b0', 'gh run list'), text('Not yet.')], 'a', {
    stamps: stamps('q', ['work', 'answer']),
  });
  const extras = buildChatExtras({} as AcpChatController, 1, {
    ...createChatThreadState('chat-fixture'),
    run: { after: 'a', confirmed: true },
  });
  const view = (messages: ThreadMessage[]) => (
    <TooltipProvider>
      <BotLookProvider chatId="c" name="Coordinator">
        <TurnFixture rootId={rootId} messages={messages} isRunning extras={extras} scroll={plainList()} />
      </BotLookProvider>
    </TooltipProvider>
  );
  const woken = (...content: Parameters<typeof assistant>[0][number][]) =>
    assistant(content, 'n1', {
      running: true,
      custom: { hiddenPromptEvent: 'Tests passed' },
      stamps: stamps(
        'n1',
        content.map(() => 'work'),
      ),
    });
  const step = (id: string, description: string, more = {}) =>
    bash(id, 'ls', { args: { command: 'ls', description }, ...more });
  const heard = () => screen.getAllByRole('status').map((status) => status.textContent);

  // The bot runs again and has not said anything yet.
  const { rerender } = render(view([asked, answered]));
  expect(screen.getByTestId('bot-answer')).toHaveTextContent('Not yet.');
  expect(screen.getByTestId('bot-working')).not.toHaveTextContent('Not yet.');

  rerender(view([asked, answered, woken(step('n-1', 'List the logs', running))]));
  expect(screen.getByTestId('bot-answer')).toHaveTextContent('Not yet.');
  expect(heard().join()).toContain('List the logs');

  rerender(view([asked, answered, woken(step('n-1', 'List the logs'), step('n-2', 'Read the report', running))]));
  expect(heard().join()).toContain('Read the report');
  expect(screen.getByRole('button', { name: 'See 2 steps' })).toBeInTheDocument();
});

it('keeps a picture the bot sent among its steps', () => {
  const picture = { type: 'image', image: 'data:image/png;base64,AAAA' } as const;
  show([
    asked,
    assistant([bash('b4', 'plot')], 'a1', { stamps: stamps('q', ['work']) }),
    assistant([picture], 'a2', { stamps: stamps('q', ['work']) }),
    assistant([bash('b5', 'ls'), text('Here it is.')], 'a3', {
      stamps: stamps('q', ['work', 'answer'], { facts: { end: 'finished' } }),
    }),
  ]);
  expect(screen.getByText('Here it is.')).toBeVisible();
  expect(screen.getByRole('button', { name: 'View image full size' })).toBeVisible();
});

it('says that a request waits while its card is out of view, and goes to it', async () => {
  let report: (entries: { isIntersecting: boolean }[]) => void = () => {};
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: typeof report) {
        report = callback;
      }
      observe() {}
      disconnect() {}
    },
  );
  const onPin = vi.fn();
  render(
    <BotLookProvider chatId="c" name="Coordinator">
      <div data-mf-chat-thread>
        <GateSlot inChat>
          <button>Allow once</button>
        </GateSlot>
      </div>
      <TranscriptScrollToBottom
        host={document.body}
        footerHeight={0}
        isPinned={() => false}
        subscribePinned={() => () => {}}
        onPin={onPin}
      />
    </BotLookProvider>,
  );
  expect(screen.getByRole('button', { name: 'Scroll to bottom' })).toBeInTheDocument();
  act(() => report([{ isIntersecting: false }]));
  await userEvent.click(screen.getByRole('button', { name: 'Waiting for you' }));
  expect(onPin).toHaveBeenCalledOnce();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Allow once' })).toHaveFocus());
  vi.unstubAllGlobals();
});
