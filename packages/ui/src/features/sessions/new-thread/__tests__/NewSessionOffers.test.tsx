/** What a new session's empty state (K11) offers: sessions to continue and tasks to start from. */
// First, because it holds the mocks.
import {
  aui,
  api,
  focus,
  DAY,
  session,
  todo,
  draft,
  setProject,
  heading,
  group,
  rows,
  click,
  show,
  resetNewSession,
} from './new-session-harness';
import { beforeEach, expect, it } from 'vitest';
import { act } from '@testing-library/react';
import type { BotDirectory } from '@qlan-ro/mainframe-types';
import type { Todo } from '@/lib/api/todos';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { useDirectory } from '../../../projects/bot-listings';
import { useSessionListLoadState } from '../../runtime/list-load-state';

beforeEach(resetNewSession);

it('offers the project’s three most recent sessions, with their status or time', async () => {
  const now = Date.now();
  aui.threads.threadItems = [
    session('old', {}, { updatedAt: now - 9 * DAY }),
    session('idle', {}, { updatedAt: now - 3 * DAY }),
    session('running', {}, { updatedAt: now - DAY, displayStatus: 'working' }),
    session('waiting', {}, { updatedAt: now, displayStatus: 'waiting', hasPending: true }),
    session('task', {}, { updatedAt: now, delegation: { taskId: 't' }, parentChatId: 'idle' }),
    session('other', {}, { projectId: 'p2', updatedAt: now - DAY }),
    session('moved', {}, { updatedAt: now, moved: { to: 'worker:s' } }),
    session('archived', { status: 'archived' }, { updatedAt: now }),
    { id: 'local-1', status: 'new' },
  ];
  draft();
  await show();
  const recent = ['Session waitingneeds you', 'Session runningrunning', 'Session idle3d'];
  expect(rows('recent')).toEqual(recent);
  expect(group('recent')).toHaveAccessibleName('Continue in mainframe');
  click('session-idle');
  expect(aui.switchToThread).toHaveBeenCalledExactlyOnceWith('idle');

  // A refresh that failed leaves what is there.
  act(() => useSessionListLoadState.setState({ failed: true }));
  expect(rows('recent')).toEqual(recent);

  setProject('p2');
  expect(heading()).toBe('What’s next for ledger-api?');
  expect(rows('recent')).toEqual(['Session other1d']);
});

it('leaves a bot’s own chat out, also after the bot was removed', async () => {
  const bots = [{ chatId: 'atlas' }, { chatId: null }];
  useDirectory.setState({
    entries: new Map([
      ['p1', { loading: false, data: { bots, removed: [{ chatId: 'iris' }] } as unknown as BotDirectory }],
    ]),
  });
  aui.threads.threadItems = [session('atlas'), session('iris'), session('plan')];
  draft();
  await show();
  expect(rows('recent')).toEqual(['Session plan1d']);
});

it.each([
  ['they are loading before the first answer', { loaded: false, failed: false }, true, 'Loading recent sessions…'],
  ['they could not be loaded', { loaded: true, failed: true }, false, 'Couldn’t load recent sessions.Try again'],
  ['nothing of a project without any, reloading or not', { loaded: true, failed: false }, true, undefined],
])('says of recent sessions: %s', async (_state, load, isLoading, text) => {
  useSessionListLoadState.setState(load);
  aui.threads.isLoading = isLoading;
  draft();
  await show();
  expect(group('recent')?.textContent).toBe(text && `Continue in mainframe${text}`);
  if (load.failed) click('recent-retry');
  expect(aui.reload).toHaveBeenCalledTimes(load.failed ? 1 : 0);
});

it('offers the three newest open tasks, and puts one in the composer once, under what was typed', async () => {
  const closed = [todo(25, { status: 'in_progress' }), todo(26, { status: 'done' })];
  api.listTodos.mockResolvedValue([todo(20), todo(21), todo(22), ...closed, todo(24)]);
  draft();
  await show();
  expect(rows('tasks')).toEqual(['Task 24#24', 'Task 22#22', 'Task 21#21']);
  expect(api.listTodos).toHaveBeenCalledWith(1, 'p1');

  click('task-24');
  expect(aui.text).toBe('Work on task #24: Task 24');
  expect(focus).toHaveBeenCalledOnce();

  aui.text = 'Careful with the cache\n';
  click('task-24');
  click('task-24');
  click('task-22');
  expect(aui.text).toBe('Careful with the cache\n\nWork on task #24: Task 24\n\nWork on task #22: Task 22');
});

it('ignores a visible task from the previous daemon', async () => {
  api.listTodos.mockResolvedValue([todo(24)]);
  draft();
  await show();
  const original = getActiveDaemon();
  try {
    setActiveDaemon({ ...original, id: 'another-daemon' });
    click('task-24');
    expect(aui.text).toBe('');
    expect(focus).not.toHaveBeenCalled();
  } finally {
    setActiveDaemon(original);
  }
});

it('says the tasks could not be loaded, and tries again', async () => {
  api.listTodos.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([todo(24)]);
  draft();
  await show();
  expect(group('tasks')).toHaveTextContent('Couldn’t load project tasks.');
  await act(async () => click('tasks-retry'));
  expect(rows('tasks')).toEqual(['Task 24#24']);
});

const LOADING = 'Loading project tasks…';

it.each<[string, [project: string, tasks: number[], shows: string | undefined][]]>([
  [
    'has none',
    [
      ['p2', [], undefined],
      ['p1', [], undefined],
    ],
  ],
  [
    'has one, and the last project answers late',
    [
      ['p2', [7], 'Task 7#7'],
      ['p1', [24], 'Task 7#7'],
    ],
  ],
  [
    'answers after the last project',
    [
      ['p1', [], LOADING],
      ['p2', [7], 'Task 7#7'],
    ],
  ],
])('shows the tasks of the project chosen only, when it %s', async (_case, steps) => {
  const answers: Record<string, (todos: Todo[]) => void> = {};
  api.listTodos.mockImplementation((_port: number, id: string) => new Promise((resolve) => (answers[id] = resolve)));
  const tasks = () => group('tasks')?.textContent?.replace('Start from a project task', '');
  draft();
  await show();
  setProject('p2');
  expect(tasks()).toBe(LOADING);
  for (const [project, numbers, shows] of steps) {
    await act(async () => answers[project]!(numbers.map((number) => todo(number))));
    expect(tasks()).toBe(shows);
  }
});
