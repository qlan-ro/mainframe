/**
 * How a run's parts stand once it is over, or once a reload has forgotten where it began: each by the end the daemon
 * read of its turn (`facts.end` on its prompt, todo #467), which these fixtures give as the provider's state says.
 */
import { screen } from '@testing-library/react';
import type { ThreadMessage } from '@assistant-ui/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { useUiPrefs } from '@/store/ui-prefs';
import { assistant, bash, failed, prompt, running, text, tool, user } from './fixtures';
import { IDLE, PROVIDERS, START, Session, echoed, play, send, standing, transcript } from './run-fixture';

vi.mock('../../AssistantForkAction', () => ({ AssistantForkAction: () => null }));
vi.mock('@/lib/api/background-tasks', () => ({
  listBackgroundTasks: vi.fn().mockResolvedValue([]),
  readBackgroundTaskOutput: vi.fn().mockResolvedValue({ text: '', truncated: false }),
}));

beforeEach(() => useUiPrefs.setState({ finishedWork: 'fold' }));

type State = 'running' | 'cancelled' | 'invalid' | 'completed';
const END = { completed: 'finished', cancelled: 'stopped' } as const;
/** The prompt of a turn whose provider says `state`, with the end the daemon reads of it. */
const asked = (state?: State, id = 'u1') => {
  const end = END[state as keyof typeof END];
  return prompt('Go', id, end ? { facts: { end } } : {});
};
const reply = (state: State | undefined, id: string, ...content: ThreadMessage['content']) =>
  assistant(content as never, id, { presentation: state && { turnId: 't1', state } });
const turn = (state: State | undefined, ...content: ThreadMessage['content']): ThreadMessage[] => [
  asked(state),
  reply(state, 'a1', ...content),
];
const settled = bash('b', 'ls');
const cut = bash('cut', 'sleep 60', running);
const half = text('I will now ch');
const more = user('More', 'u2');
const boom = assistant([text('Overloaded')], 'e', { custom: { errorText: 'API Error: overloaded' } });
const done = reply('completed', 'a2', bash('c', 'ls'), text('Done'));
const agent = tool({ ...running, toolCallId: 'agent', toolName: 'Task', args: { prompt: 'Look' } });

it.each<[string, ThreadMessage[], ThreadMessage[], string]>([
  ['interrupted in its words', turn('running', settled, half), turn('cancelled', settled, half), 'stopped'],
  ['interrupted while it thought', turn('running', settled), turn('cancelled', settled), 'stopped'],
  ['interrupted in a step', turn('running', settled, cut), turn('cancelled', settled, cut), 'stopped'],
  [
    'interrupted in a step the interrupt failed',
    turn('running', cut),
    turn('cancelled', bash('cut', 'sleep 60', failed)),
    'stopped',
  ],
  // Nothing says how a killed process left its turn; a step that never came back keeps it open.
  ['killed after a step', turn('running', settled, half), turn('running', settled, half), 'neutral'],
  ['killed in a step', turn('running', settled, cut), turn('running', settled, cut), 'neutral+'],
  ['killed with an agent nothing lists', turn('running', agent), turn('running', agent), 'neutral+'],
  [
    'over an error it got over',
    [...turn('running', settled), boom],
    [...turn('completed', settled), boom, done],
    'finished',
  ],
  [
    'on an error',
    turn('running', settled),
    [prompt('Go', 'u1', { facts: { end: 'error' } }), reply('invalid', 'a1', settled), boom],
    'error',
  ],
  [
    'before a steer an error came after',
    turn(undefined, settled),
    [...turn(undefined, settled), more, boom],
    'neutral',
  ],
  [
    'in parts, each by its own messages',
    [...turn('running', settled), more],
    [...turn('invalid', settled), asked('completed', 'u2'), done],
    'neutral finished',
  ],
])('stands the same live and after a reload when it ended %s', async (_how, live, over, stands) => {
  const session = Session.open([]);
  await play(session, [
    [[START, transcript(live)], 'running'],
    [[transcript(over), IDLE], stands],
  ]);
  session.close();
  Session.open(over);
  expect(standing()).toBe(stands);
});

const cutRow = () => screen.getByTestId('chat-row-cut');

it.each(PROVIDERS)(
  'reads a run of %s it was reloaded into by what is written, its start unknown',
  async (_name, state) => {
    const written = [...turn(state, settled), more, reply(state, 'a2', bash('c', 'ls'))];
    const session = Session.reload(turn(state, settled));
    expect(standing()).toBe('running');
    await play(session, [
      [send(), 'running'],
      [[transcript(written.slice(0, 3)), echoed()], 'neutral'],
      [[transcript(written)], 'neutral running'],
      [[IDLE], 'neutral neutral'],
    ]);
    session.close();

    // A step the provider says runs keeps its turn in progress, though somebody wrote after it.
    const live = state === 'running';
    const stepped = Session.reload([...turn(state, cut), more]);
    expect(standing()).toBe(live ? 'running' : 'neutral+');
    expect(cutRow()).toHaveTextContent(live ? 'Running' : 'No result recorded');
    await play(stepped, [[[IDLE], 'neutral+']]);
    expect(cutRow()).toHaveTextContent('No result recorded');
    await play(stepped, [[send(), live ? 'running' : 'neutral+']]);
  },
);

it.each([
  ['cancelled', 'Stopped', 'stopped', 'Stopped, not answered'],
  ['invalid', 'No result recorded', 'no result', 'Not answered'],
  [undefined, 'No result recorded', 'no result', 'Not answered'],
] as const)('reads an open step, pill and question as its turn says: %s', (state, word, receipt, question) => {
  useUiPrefs.setState({ finishedWork: 'open' });
  const worktree = tool({ ...running, toolCallId: 'wt', toolName: 'EnterWorktree', args: { name: 'x' } });
  const ask = { question: 'Which?', header: 'Order', options: [] };
  const open = tool({ ...running, toolCallId: 'q', toolName: 'AskUserQuestion', args: { questions: [ask] } });
  Session.open(turn(state, settled, text('Now'), cut, worktree, open));
  expect(cutRow()).toHaveTextContent(`${word}: Ran`);
  expect(screen.getByTestId('chat-row-cut-receipt')).toHaveTextContent(receipt);
  expect(screen.getByTestId('chat-marker-enterworktree')).toHaveTextContent(receipt);
  expect(screen.getByTestId('chat-ask-header').textContent).toBe('Order');
  expect(screen.getByTestId('chat-ask-status').textContent).toBe(question);
});
