import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/api/todos', () => ({
  listTodos: vi.fn(),
  createTodo: vi.fn(),
  updateTodo: vi.fn(),
  moveTodo: vi.fn(),
}));

const ws = vi.hoisted(() => ({ emit: (_event: object) => {} }));
vi.mock('@/lib/daemon/ws-client', () => ({
  daemonWs: { onEvent: (listener: (event: object) => void) => ((ws.emit = listener), () => {}) },
}));

import { installTaskStartSubscriber } from '../task-start-subscriber';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { storeDeletes } from '../../undo-delete/pending';
import { useTodosStore, selectProjectTodos } from '../use-todos-store';
import * as todosApi from '@/lib/api/todos';
import type { Todo } from '@/lib/api/todos';

const PORT = 31415;
const A = 'proj-abc';
const B = 'proj-xyz';
const store = () => useTodosStore.getState();
const entry = (projectId: string | null) => selectProjectTodos(projectId)(store());

function makeTodo(id: string): Todo {
  return {
    id,
    number: 1,
    project_id: A,
    title: id,
    body: '',
    status: 'open',
    type: 'feature',
    priority: 'medium',
    labels: [],
    assignees: [],
    milestone: null,
    dependencies: [],
    order_index: 0,
    created_at: '2026-06-01T00:00:00.000Z',
    updated_at: '2026-06-01T00:00:00.000Z',
  };
}

const TODO_A = makeTodo('todo-a');
const TODO_B = makeTodo('todo-b');

function deferred() {
  let resolve!: (v: Todo[]) => void;
  const promise = new Promise<Todo[]>((res) => (resolve = res));
  return { promise, resolve };
}

beforeEach(() => {
  useTodosStore.setState({ entries: {} });
  vi.clearAllMocks();
});

describe('useTodosStore.load', () => {
  it('fills each project bucket side by side and marks only the loading one as loading', async () => {
    vi.mocked(todosApi.listTodos)
      .mockResolvedValueOnce([TODO_A])
      .mockImplementationOnce(() => new Promise<Todo[]>(() => {}));
    await store().load(PORT, A);
    void store().load(PORT, B);

    expect(entry(A)).toEqual({ todos: [TODO_A], loading: false, error: null, loaded: true });
    expect(entry(B).loading).toBe(true);
  });

  it('drops a superseded load for the same project', async () => {
    const slow = deferred();
    vi.mocked(todosApi.listTodos)
      .mockImplementationOnce(() => slow.promise)
      .mockResolvedValueOnce([TODO_B]);
    const first = store().load(PORT, A);
    await store().load(PORT, A);
    slow.resolve([TODO_A]);
    await first;

    expect(entry(A).todos).toEqual([TODO_B]);
  });

  it('lets a slow load land in its own bucket after another project loads', async () => {
    const slow = deferred();
    vi.mocked(todosApi.listTodos)
      .mockImplementationOnce(() => slow.promise)
      .mockResolvedValueOnce([TODO_B]);
    const pendingA = store().load(PORT, A);
    await store().load(PORT, B);
    slow.resolve([TODO_A]);
    await pendingA;

    expect(entry(A).todos).toEqual([TODO_A]);
    expect(entry(B).todos).toEqual([TODO_B]);
  });

  it.each([
    ['an Error', new Error('db unavailable'), 'db unavailable'],
    ['a non-Error value', 'string error', 'Couldn’t load tasks'],
  ])('records %s as the failed project error only', async (_name, thrown, message) => {
    vi.mocked(todosApi.listTodos).mockResolvedValueOnce([TODO_B]).mockRejectedValueOnce(thrown);
    await store().load(PORT, B);
    await store().load(PORT, A);

    expect(entry(A)).toEqual({ todos: [], loading: false, error: message });
    expect(entry(B)).toEqual({ todos: [TODO_B], loading: false, error: null, loaded: true });
  });
});

describe('useTodosStore mutations', () => {
  beforeEach(() => {
    vi.mocked(todosApi.createTodo).mockResolvedValue(TODO_B);
    vi.mocked(todosApi.updateTodo).mockResolvedValue(TODO_B);
    vi.mocked(todosApi.moveTodo).mockResolvedValue(TODO_B);
  });

  it.each([
    [
      'create',
      () => store().create(PORT, { title: 'x' }, B),
      todosApi.createTodo,
      [PORT, { title: 'x', projectId: B }],
    ],
    [
      'update',
      () => store().update(PORT, 'todo-b', { title: 'x' }, B),
      todosApi.updateTodo,
      [PORT, 'todo-b', { title: 'x' }],
    ],
    ['move', () => store().move(PORT, 'todo-b', 'done', B), todosApi.moveTodo, [PORT, 'todo-b', 'done']],
  ] as const)('%s calls the API then refetches its own project only', async (_name, run, api, args) => {
    vi.mocked(todosApi.listTodos).mockResolvedValueOnce([TODO_A]).mockResolvedValue([TODO_B]);
    await store().load(PORT, A);
    await run();

    expect(api).toHaveBeenCalledExactlyOnceWith(...args);
    expect(todosApi.listTodos).toHaveBeenCalledTimes(2);
    expect(todosApi.listTodos).toHaveBeenLastCalledWith(PORT, B);
    expect(entry(B).todos).toEqual([TODO_B]);
    expect(entry(A).todos).toEqual([TODO_A]);
  });
});

it('leaves a deleted task out, through a reload, until Undo', async () => {
  vi.mocked(todosApi.listTodos).mockResolvedValue([TODO_A]);
  await store().load(PORT, A);
  const worker = getActiveDaemon().id;
  storeDeletes([
    { id: 'd', kind: 'task', worker, scope: A, key: TODO_A.id, title: TODO_A.title, verb: 'Deleted', due: 0 },
  ]);
  expect(entry(A).todos).toEqual([]);
  await store().load(PORT, A);
  expect(entry(A).todos).toEqual([]);
  storeDeletes([]);
  expect(entry(A).todos).toEqual([TODO_A]);
});

describe('a task started by a chat’s first message', () => {
  const update = (chat: object) => ws.emit({ type: 'chat.updated', chat: { id: 'c', projectId: A, ...chat } });
  const linked = { taskKey: 'todo:todo-a' };
  const started = { ...linked, taskStartedAt: '2026-06-01T00:00:00.000Z' };

  it('shows as moved, and stays where the user puts it afterwards', async () => {
    installTaskStartSubscriber(PORT);
    vi.mocked(todosApi.listTodos)
      .mockResolvedValueOnce([TODO_A])
      .mockResolvedValueOnce([{ ...TODO_A, status: 'in_progress' }])
      .mockResolvedValue([TODO_A]);
    await store().load(PORT, A);
    update(linked);
    expect(todosApi.listTodos).toHaveBeenCalledTimes(1);

    update(started);
    await vi.waitFor(() => expect(entry(A).todos[0]!.status).toBe('in_progress'));

    await store().move(PORT, 'todo-a', 'open', A);
    update(started);
    expect(todosApi.listTodos).toHaveBeenCalledTimes(3);
  });

  it('asks again when the tasks were being read as it moved, and reads no project nobody opened', async () => {
    installTaskStartSubscriber(PORT);
    const early = deferred();
    vi.mocked(todosApi.listTodos)
      .mockImplementationOnce(() => early.promise)
      .mockResolvedValueOnce([{ ...TODO_A, status: 'in_progress' }]);
    const first = store().load(PORT, A);
    update(started);
    early.resolve([TODO_A]);
    await first;
    await vi.waitFor(() => expect(entry(A).todos[0]!.status).toBe('in_progress'));

    update({ ...started, id: 'other', projectId: B });
    expect(todosApi.listTodos).toHaveBeenCalledTimes(2);
  });
});

describe('selectProjectTodos', () => {
  it('returns one shared empty entry for a null project and for one never loaded', () => {
    const unscoped = entry(null);
    expect(unscoped).toEqual({ todos: [], loading: false, error: null });
    // A fresh object per read would loop useSyncExternalStore.
    expect(entry('never-loaded')).toBe(unscoped);
  });
});
