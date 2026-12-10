/** Writing into a run: a message sent, queued, delivered or failed ends no part of it. */
import { screen } from '@testing-library/react';
import type { ThreadMessage } from '@assistant-ui/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useUiPrefs } from '@/store/ui-prefs';
import { assistant, bash, prompt, running, text, tool, user } from './fixtures';
import {
  IDLE,
  PROVIDERS,
  START,
  Session,
  echoed,
  play,
  queued,
  send,
  sendFailed,
  standing,
  transcript,
} from './run-fixture';
import type { Step } from './run-fixture';

vi.mock('../../AssistantForkAction', () => ({ AssistantForkAction: () => null }));
vi.mock('@/lib/api/background-tasks', () => ({
  listBackgroundTasks: vi.fn().mockResolvedValue([]),
  readBackgroundTaskOutput: vi.fn().mockResolvedValue({ text: '', truncated: false }),
}));

beforeEach(() => useUiPrefs.setState({ finishedWork: 'fold' }));

const asked = user('Go', 'u1');
const steer = (id = 'u2') => user('x', id);
const step = bash('b', 'ls');

/**
 * The run's last part is the running turn: no record, its steps open. A part before it (with no daemon stamps
 * a steer opens a turn of its own here) is over, so it has its record, folded: nothing on it says it still runs.
 */
describe.each(PROVIDERS)('in a chat of %s', (_name, state) => {
  const said = state && { turnId: 't1', state };
  const reply = (id: string, ...content: ThreadMessage['content']) =>
    assistant(content as never, id, { presentation: said });
  const agent = tool({ toolCallId: 'agent', toolName: 'CollabAgent', args: { prompt: 'Look' }, ...running });
  const busy = [asked, reply('a1', bash('b', 'pnpm test', running), agent)];
  const between = [asked, reply('a1', step)];
  const begin = (messages: ThreadMessage[]): Step => [
    [...send('first'), transcript([asked]), echoed('first'), START, transcript(messages)],
    'running',
  ];
  const sent = (started: ThreadMessage[]): Step[] => [
    begin(started),
    [send(), 'running'],
    [[echoed(), queued()], 'running'],
    [[transcript([...started, steer()])], 'running'],
    [[START], 'running'],
    [[transcript([...started, steer(), reply('a2', bash('c', 'ls'))])], 'neutral running'],
  ];
  const one = [...between, steer('s1'), steer('s2'), reply('a2', bash('c', 'ls'))];
  const result = user('<mainframe-task-result task="t" status="completed">ok</mainframe-task-result>', 't');
  const two = [...one, result, reply('a3', bash('d', 'ls'))];
  const finished = [
    prompt('Go', 'u1', { facts: { end: 'finished' } }),
    assistant([step, bash('cut', 'sleep 60', running), text('Done')], 'a1', {
      presentation: said && { ...said, state: 'completed' },
    }),
  ];

  it.each<[string, ThreadMessage[], Step[]]>([
    ['goes on under a message sent while steps run', [], sent(busy)],
    ['goes on under a message sent between two steps', [], sent(between)],
    [
      'goes on under several messages and a delivered task result, and claims no end for its parts once idle',
      [],
      [
        begin(between),
        [[transcript(one.slice(0, 3))], 'running'],
        [[transcript(one.slice(0, 4))], 'running'],
        [[transcript(one)], 'neutral running'],
        [[transcript(two.slice(0, 6))], 'neutral running'],
        [[transcript(two)], 'neutral neutral running'],
        [[IDLE], 'neutral neutral neutral'],
      ],
    ],
    [
      'goes on when the message failed',
      [],
      [
        begin(busy),
        [[...send(), sendFailed()], 'running'],
        [[transcript([...busy, reply('a2', bash('c', 'ls'))])], 'running'],
      ],
    ],
    [
      'never wakes a turn that had ended, not even by a step it left open',
      finished,
      [
        [send(), 'finished'],
        [[transcript([...finished, steer()]), echoed()], 'finished'],
        [[START], 'finished'],
        [[transcript([...finished, steer(), assistant([bash('n', 'ls')], 'a2')])], 'finished running'],
      ],
    ],
    [
      'wakes no turn by a send that fails, or is sent again',
      between,
      [
        [[...send(), sendFailed()], 'neutral'],
        [
          [
            { type: 'local.message.retrying', clientId: 'p' },
            { type: 'run.started', optimistic: true },
          ],
          'neutral',
        ],
      ],
    ],
  ])('%s', async (_what, opened, steps) => play(Session.open(opened), steps));

  it.each([
    ['nothing in it yet', assistant([], 'a2', { running: true }), 'neutral'],
    ['only blank text', assistant([text(' ')], 'a2', { running: true, presentation: said }), 'neutral'],
    ['a thought that has no words yet', reply('a2', { type: 'reasoning', text: '' }), 'neutral'],
    ['words the provider has not placed', assistant([text('Su')], 'a2', { running: true }), 'neutral running'],
  ])('runs on in a reply with %s', async (_what, blank, stands) => {
    const session = Session.open([]);
    await play(session, [begin(between), [[transcript([...between, steer(), blank])], stands]]);
    expect(screen.getByTestId('chat-thread-running')).toBeInTheDocument();
  });
});

const done = [asked, assistant([step, text('Done')], 'a1')];
const codex = (state: 'running' | 'completed', end?: 'finished') => [
  prompt('Go', 'u1', end ? { facts: { end } } : {}),
  assistant([step], 'a1', { presentation: { provider: 'codex', state } }),
];
const over = codex('completed', 'finished');

it.each<[string, ThreadMessage[], Step[]]>([
  [
    'tells a queued prompt’s run from the one before, though the thread never showed idle',
    [],
    [
      [[{ ...START, startedAtMs: 5 }, transcript(codex('running'))], 'running'],
      [[transcript(over), { ...START, startedAtMs: 9 }, transcript([...over, steer()])], 'finished'],
      [[transcript([...over, steer(), assistant([bash('c', 'ls')], 'a2')])], 'finished running'],
    ],
  ],
  [
    'keeps a turn running under a second message sent before its first words',
    [],
    [
      [[...send('first'), transcript([asked]), echoed('first'), ...send()], ''],
      [[transcript([asked, assistant([step], 'a1')])], 'running'],
    ],
  ],
  [
    // A background agent came back and the turn goes on, with no message from the viewer.
    'runs on over a send that failed while it was idle',
    done,
    [[[...send(), sendFailed(), START, transcript([...done, assistant([bash('c', 'ls', running)], 'a2')])], 'running']],
  ],
])('%s', async (_what, opened, steps) => play(Session.open(opened), steps));

it('keeps its state when the transcript is drawn again between a steer and its reply', async () => {
  const session = Session.open([]);
  await play(session, [
    [[...send('first'), transcript([asked]), echoed('first'), START, transcript([...done, steer()])], 'running'],
  ]);
  session.remount();
  expect(standing()).toBe('running');
});

it('draws nothing for the coming reply but the one status row under the message sent', async () => {
  const sentBefore = { ...asked, createdAt: new Date(Date.now() - 3 * 60 * 60_000) } as ThreadMessage;
  const session = Session.reload([sentBefore]);
  expect(screen.getByTestId('chat-reply-placeholder')).toBeInTheDocument();
  expect(screen.queryByTestId('chat-assistant-message')).toBeNull();
  expect(screen.getAllByTestId('chat-message-footer')).toHaveLength(1);
  // It claims no gap in the conversation.
  expect(screen.getAllByTestId('chat-time-marker')).toHaveLength(1);
  const status = screen.getByTestId('chat-turn-status');
  // The row is not mounted again, which would restart its clock and its fade.
  await session.apply({ type: 'context.usage', percentage: 1, totalTokens: 1, maxTokens: 2 });
  await session.says(sentBefore);
  // The composer owns queued prompts.
  await session.apply(queued());
  expect(screen.getByTestId('chat-turn-status')).toBe(status);
  expect(screen.queryByText('also the tests')).toBeNull();
});
