import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { ConfirmDialogHost } from '@/components/overlays/ConfirmDialogHost';
import { TooltipProvider } from '@/components/ui/tooltip';
import { ApiRequestError } from '@/lib/api/http';
import * as api from '@/lib/api/todos';
import { TaskEditHost } from '../TaskEditHost';
import { useTodosStore } from '../use-todos-store';

vi.mock('@/features/sessions/use-projects', () => ({
  useProjects: () => ({
    projects: [
      { id: 'one', name: 'Garden' },
      { id: 'two', name: 'House' },
    ],
  }),
}));
vi.mock('../use-start-todo-session', () => ({ useStartTodoSession: () => vi.fn() }));
vi.mock('@/lib/api/todos', () => ({
  listTodos: vi.fn(),
  createTodo: vi.fn(),
  updateTodo: vi.fn(),
  listAttachments: vi.fn(async () => []),
}));

const original: api.Todo = {
  id: 'plant',
  project_id: 'one',
  number: 1,
  title: 'Plant flowers',
  body: 'Water daily.\n\n',
  priority: 'medium',
  status: 'open',
  type: 'feature',
  labels: ['spring'],
  dependencies: [],
  assignees: [],
  created_at: '2026-01-01',
  updated_at: '2026-02-01',
  order_index: 0,
};
const port = 43216;
let tasks: api.Todo[];
const load = () => useTodosStore.getState().load(port, 'one');
const save = () => userEvent.click(screen.getByTestId('tasks-edit-save'));
const body = () => screen.getByTestId('tasks-edit-body');

beforeEach(() => {
  vi.clearAllMocks();
  useTodosStore.setState({ entries: {} });
  tasks = [original];
  vi.mocked(api.listTodos).mockImplementation(async (_, project) =>
    project === 'one'
      ? tasks
      : [{ ...original, id: 'paint', project_id: 'two', number: 3, title: 'Paint door', labels: ['summer'] }],
  );
  vi.mocked(api.createTodo).mockImplementation(async (_, input) => ({ ...original, ...input, id: 'new' }));
  vi.mocked(api.updateTodo).mockImplementation(async (_, id, input) => {
    const { expected, ...patch } = input;
    const task = tasks.find((t) => t.id === id);
    if (!task) throw new ApiRequestError('Missing', [], 404);
    if (expected?.body !== undefined && expected.body !== task.body) throw new ApiRequestError('Changed', [], 409);
    tasks = tasks.map((t) => (t.id === id ? { ...t, ...patch } : t));
    return tasks[0]!;
  });
});

async function open(todoId: string | null = original.id) {
  await load();
  const close = vi.fn();
  render(
    <TooltipProvider>
      <TaskEditHost port={port} edit={{ projectId: 'one', todoId }} onClose={close} />
      <ConfirmDialogHost />
    </TooltipProvider>,
  );
  if (todoId) await userEvent.click(screen.getByTestId('tasks-read-edit'));
  return close;
}

it.each(['on reload', 'on save'])('keeps the draft after deletion %s and saves it only as a new task', async (mode) => {
  const close = await open();
  fireEvent.change(body(), { target: { value: 'Water twice.' } });
  tasks = [];
  if (mode === 'on reload') await act(load);
  else await save();
  expect(body()).toHaveValue('Water twice.');
  expect(screen.getByText(/was deleted/)).toBeVisible();
  expect(api.createTodo).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Save as new task' }));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(api.createTodo).toHaveBeenCalledWith(
    port,
    expect.objectContaining({ projectId: 'one', body: 'Water twice.', title: 'Plant flowers' }),
  );
  expect(api.updateTodo).toHaveBeenCalledTimes(mode === 'on reload' ? 0 : 1);
});

it('switches the label and dependency lists and clears the first project’s selection', async () => {
  await open(null);
  await userEvent.click(screen.getByTestId('tasks-dep-input'));
  await userEvent.click(screen.getByTestId('tasks-dep-opt-1'));
  await userEvent.click(screen.getByTestId('tasks-edit-project-two'));
  expect(screen.queryByTestId('tasks-dep-pill-1')).toBeNull();
  await userEvent.click(await screen.findByTestId('tasks-dep-input'));
  await userEvent.click(await screen.findByText('Paint door'));
  await userEvent.type(screen.getByTestId('tasks-label-input'), 's');
  expect(screen.getByText('summer')).toBeVisible();
  expect(screen.queryByText('spring')).toBeNull();
  await userEvent.keyboard('{Escape}');
  fireEvent.change(screen.getByTestId('tasks-label-input'), { target: { value: '' } });
  await userEvent.type(screen.getByTestId('tasks-edit-title'), 'Paint house');
  await save();
  expect(api.createTodo).toHaveBeenCalledWith(port, expect.objectContaining({ projectId: 'two', dependencies: [3] }));
});

it('lets the editor remove a dependency whose task is gone', async () => {
  tasks = [{ ...original, dependencies: [8] }];
  await open();
  expect(screen.getByTestId('tasks-dep-pill-8')).toHaveTextContent('#8 unavailable');
  await userEvent.click(screen.getByRole('button', { name: 'Remove dependency on #8' }));
  await save();
  expect(tasks[0]?.dependencies).toEqual([]);
});

it('sends only priority and preserves the imported description’s blank line', async () => {
  await open();
  await userEvent.click(screen.getByRole('radio', { name: 'High' }));
  await save();
  expect(tasks[0]?.body).toBe(original.body);
  expect(api.updateTodo).toHaveBeenCalledWith(port, 'plant', { priority: 'high', expected: { priority: 'medium' } });
});

it('keeps concurrent changes to status, labels and description when editing the title', async () => {
  await open();
  tasks = [{ ...original, status: 'done', labels: ['summer'], body: 'Weekly' }];
  fireEvent.change(screen.getByTestId('tasks-edit-title'), { target: { value: 'Plant roses' } });
  await save();
  expect(tasks[0]).toMatchObject({ title: 'Plant roses', status: 'done', labels: ['summer'], body: 'Weekly' });
});

it('asks before overwriting a competing description and keeps the text on cancel', async () => {
  const close = await open();
  tasks = [{ ...original, body: 'Weekly' }];
  fireEvent.change(body(), { target: { value: 'Twice daily' } });
  await save();
  expect(tasks[0]?.body).toBe('Weekly');
  expect(await screen.findByRole('alertdialog')).toHaveTextContent(/description/i);
  await userEvent.click(screen.getByTestId('confirm-dialog-cancel'));
  expect(body()).toHaveValue('Twice daily');
  await save();
  await userEvent.click(await screen.findByTestId('confirm-dialog-confirm'));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(tasks[0]?.body).toBe('Twice daily');
});
