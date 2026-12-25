// First, because it holds the mocks.
import {
  aui,
  api,
  focus,
  todo,
  draft,
  setProject,
  group,
  rows,
  click,
  show,
  resetNewSession,
} from './new-session-harness';
import { beforeEach, expect, it } from 'vitest';
import { act } from '@testing-library/react';
import type { Todo } from '@/lib/api/todos';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';

beforeEach(resetNewSession);

it('offers the five newest open tasks, and puts one in the composer once, under what was typed', async () => {
  const closed = [todo(25, { status: 'in_progress' }), todo(26, { status: 'done' })];
  api.listTodos.mockResolvedValue([todo(18), todo(19), todo(20), todo(21), todo(22), ...closed, todo(24)]);
  draft();
  await show();
  expect(rows('tasks')).toEqual(['Task 24#24', 'Task 22#22', 'Task 21#21', 'Task 20#20', 'Task 19#19']);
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
