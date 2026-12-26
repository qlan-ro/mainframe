import type { ComponentProps } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Project } from '@qlan-ro/mainframe-types';
import { TaskEditModal } from '../TaskEditModal';
import { useTodosStore } from '../../use-todos-store';
import { useUiPrefs } from '@/store/ui-prefs';
import { ConfirmDialogHost } from '@/components/overlays/ConfirmDialogHost';
import * as todosApi from '@/lib/api/todos';
import type { Todo } from '@/lib/api/todos';

vi.mock('@/lib/api/todos', () => ({
  listTodos: vi.fn().mockResolvedValue([]),
  createTodo: vi.fn(async (_port: number, input: object) => ({ id: 'new-task', ...input })),
  updateTodo: vi.fn(async (_port: number, id: string, input: object) => ({ id, ...input })),
  deleteTodo: vi.fn().mockResolvedValue(undefined),
  listAttachments: vi.fn().mockResolvedValue([]),
  uploadAttachment: vi.fn().mockResolvedValue(undefined),
}));

const PROJECTS: Project[] = [
  { id: 'proj-1', name: 'Mainframe', path: '/repos/mainframe' } as Project,
  { id: 'proj-2', name: 'Sidecar', path: '/repos/sidecar' } as Project,
];
const sizes = { tasks: { width: 900, height: 700 }, 'tasks-sidebar-edit': { width: 650, height: 640 } };
const longDescription = Array.from({ length: 100 }, (_, index) => `Description line ${index + 1}`).join('\n');

const TODO: Todo = {
  id: 'task-1',
  number: 1,
  project_id: 'proj-1',
  title: 'Long task',
  body: longDescription,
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

function renderModal(props: Partial<ComponentProps<typeof TaskEditModal>> = {}) {
  return render(
    <>
      <TaskEditModal
        port={31415}
        projectId="proj-1"
        todo={props.todo ?? null}
        allTodos={props.todo ? [props.todo] : []}
        allLabels={props.allLabels ?? []}
        projects={props.projects}
        onClose={props.onClose ?? vi.fn()}
        onStartSession={props.onStartSession}
      />
      <ConfirmDialogHost />
    </>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  useTodosStore.setState({ entries: {} });
  useUiPrefs.setState({ dialogSizes: sizes });
});

describe('TaskEditModal — project field', () => {
  it('is hidden for a single candidate and while editing, even with several candidates', () => {
    const { unmount } = renderModal({ projects: [PROJECTS[0]!] });
    expect(screen.queryByTestId('tasks-edit-project')).toBeNull();
    unmount();
    renderModal({ todo: TODO, projects: PROJECTS });
    expect(screen.queryByTestId('tasks-edit-project')).toBeNull();
  });

  it('defaults to the projectId prop and writes the create to a retargeted project', async () => {
    renderModal({ projects: PROJECTS });
    expect(screen.getByTestId('tasks-edit-project-proj-1')).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('tasks-edit-project-proj-2')).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByText('Mainframe')).toBeInTheDocument();

    await userEvent.click(screen.getByTestId('tasks-edit-project-proj-2'));
    expect(screen.getByTestId('tasks-edit-project-proj-2')).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('tasks-edit-project-proj-1')).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByText('Sidecar')).toBeInTheDocument();

    await userEvent.type(screen.getByTestId('tasks-edit-title'), 'Cross-project task');
    await userEvent.click(screen.getByTestId('tasks-edit-save'));
    await waitFor(() =>
      expect(todosApi.createTodo).toHaveBeenCalledWith(
        31415,
        expect.objectContaining({ title: 'Cross-project task', projectId: 'proj-2' }),
      ),
    );
  });
});

describe('TaskEditModal — sizing', () => {
  it('restores its saved size and keeps a dragged size on reopen without touching other dialogs', () => {
    const view = renderModal();
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveStyle({ width: '650px', height: '640px' });
    vi.spyOn(dialog, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 650, 640));

    fireEvent.pointerDown(screen.getByTestId('dialog-resize-grabber-tasks-sidebar-edit'), {
      button: 0,
      clientX: 650,
      clientY: 640,
    });
    fireEvent.pointerMove(window, { clientX: 680, clientY: 660 });
    fireEvent.pointerUp(window);
    view.unmount();
    renderModal();

    expect(screen.getByRole('dialog')).toHaveStyle({ width: '710px', height: '680px' });
    expect(useUiPrefs.getState().dialogSizes).toEqual({ ...sizes, 'tasks-sidebar-edit': { width: 710, height: 680 } });
  });
});

describe('TaskEditModal — long description', () => {
  const input = expect.objectContaining({ title: 'Long task', body: `${longDescription} revised` });
  it.each([
    ['create', null, () => expect(todosApi.createTodo).toHaveBeenCalledWith(31415, input)],
    ['edit', TODO, () => expect(todosApi.updateTodo).toHaveBeenCalledWith(31415, 'task-1', input)],
  ] as const)('preserves all 100 description lines on %s', async (_mode, todo, assertSaved) => {
    const onClose = vi.fn();
    renderModal({ todo, onClose });
    fireEvent.change(screen.getByTestId('tasks-edit-title'), { target: { value: 'Long task' } });
    await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
    const user = userEvent.setup();
    const body = screen.getByTestId('tasks-edit-body');
    await user.click(body);
    if (!todo) await user.paste(longDescription);
    await user.keyboard('{Control>}{End}{/Control} revised');
    expect(body).toHaveValue(`${longDescription} revised`);
    await user.click(screen.getByTestId('tasks-edit-save'));

    await waitFor(() => {
      assertSaved();
      expect(onClose).toHaveBeenCalledOnce();
    });
  });
});

it('saves what was edited after the reply to the first try was lost', async () => {
  const onClose = vi.fn();
  renderModal({ onClose });
  const fill = (field: string, value: string) =>
    fireEvent.change(screen.getByTestId(`tasks-edit-${field}`), { target: { value } });
  let first = {} as Todo;
  vi.mocked(todosApi.createTodo)
    .mockImplementationOnce(async (_port, input) => {
      first = { ...TODO, ...input, id: 'first' };
      throw new Error('offline');
    })
    .mockImplementationOnce(async () => first);
  fill('title', 'Fix login');
  fill('milestone', 'v2');
  await userEvent.click(screen.getByTestId('tasks-edit-save'));
  await waitFor(() => expect(screen.getByTestId('tasks-edit-save')).toBeEnabled());
  expect(onClose).not.toHaveBeenCalled();

  fill('body', 'Only on Safari');
  fill('milestone', '');
  await userEvent.click(screen.getByTestId('tasks-edit-save'));
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(todosApi.updateTodo).toHaveBeenCalledExactlyOnceWith(
    31415,
    'first',
    expect.objectContaining({ title: 'Fix login', body: 'Only on Safari', milestone: '' }),
  );
});

describe('TaskEditModal — pasted images', () => {
  it.each([
    ['an existing task', TODO, 'task-1'],
    ['a new task', null, 'new-task'],
  ])('uploads an image pasted into the description of %s on save', async (_, todo, id) => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderModal({ todo, onClose });
    if (!todo) await user.type(screen.getByTestId('tasks-edit-title'), 'With a picture');
    const file = new File(['picture'], 'shot.png', { type: 'image/png' });
    const clipboardData = { items: [{ type: file.type, getAsFile: () => file }] };
    fireEvent.paste(screen.getByTestId('tasks-edit-body'), { clipboardData });
    await screen.findByText('shot.png');
    await user.click(screen.getByTestId('tasks-edit-save'));
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(todosApi.uploadAttachment).toHaveBeenCalledExactlyOnceWith(
      31415,
      id,
      expect.objectContaining({ filename: 'shot.png', data: btoa('picture') }),
    );
  });
});

describe('TaskEditModal — leaving', () => {
  it('asks before it deletes the task, by name', async () => {
    const onClose = vi.fn();
    renderModal({ todo: TODO, onClose });
    await userEvent.click(screen.getByTestId('tasks-edit-delete'));
    expect(screen.getByRole('alertdialog')).toHaveAccessibleName('Delete “Long task”?');
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancel' }));
    expect(todosApi.deleteTodo).not.toHaveBeenCalled();

    await userEvent.click(screen.getByTestId('tasks-edit-delete'));
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete task' }));
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(vi.mocked(todosApi.deleteTodo).mock.calls[0]?.slice(0, 2)).toEqual([31415, 'task-1']);
  });

  it('closes at once when nothing changed, and asks when something did', async () => {
    const onClose = vi.fn();
    renderModal({ todo: TODO, onClose });
    await userEvent.type(screen.getByTestId('tasks-edit-body'), '!');
    await userEvent.type(screen.getByTestId('tasks-edit-body'), '{Backspace}');
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledOnce();

    await userEvent.type(screen.getByTestId('tasks-edit-body'), ' More.');
    await userEvent.keyboard('{Escape}');
    expect(screen.getByRole('alertdialog')).toHaveAccessibleName('Discard changes?');
    expect(onClose).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['open', true],
    ['in_progress', true],
    ['done', false],
  ] as const)('a task that is %s can start a session: %s', async (status, can) => {
    const onStartSession = vi.fn();
    renderModal({ todo: { ...TODO, status }, onStartSession });
    const start = screen.queryByRole('button', { name: 'Start session' });
    if (!can) return expect(start).toBeNull();
    await userEvent.click(start!);
    expect(onStartSession).toHaveBeenCalledExactlyOnceWith('task-1');
  });
});

describe('TaskEditModal — labels', () => {
  const field = () => screen.getByTestId('tasks-label-input');
  const labels = () => screen.queryAllByTestId(/^tasks-label-pill-/).map((pill) => pill.textContent);
  const rows = () => screen.queryAllByRole('option').map((row) => row.textContent);

  it('lists the labels that match, creates one only from its row, and keeps the text it leaves', async () => {
    renderModal({ allLabels: ['authentication', 'oauth', 'ui'] });
    await userEvent.type(field(), 'auth');
    expect(rows()).toEqual(['authentication', 'oauth', "Create 'auth'"]);

    await userEvent.click(screen.getByTestId('tasks-edit-title'));
    expect(field()).toHaveValue('auth');
    expect(labels()).toEqual([]);
    expect(rows()).toEqual([]);

    await userEvent.click(field());
    await userEvent.keyboard('{Enter}{Enter}');
    expect(labels()).toEqual(['authentication']);
    expect(field()).toHaveValue('');

    await userEvent.type(field(), 'auth');
    await userEvent.click(screen.getByTestId('tasks-label-create'));
    expect(labels()).toEqual(['authentication', 'auth']);
  });

  it('offers a label once, whatever its case, and creates several from commas', async () => {
    renderModal({ allLabels: ['UI'] });
    await userEvent.type(field(), 'ui');
    expect(rows()).toEqual(['UI']);
    await userEvent.type(field(), ', api, db{Enter}');
    expect(labels()).toEqual(['UI', 'api', 'db']);
    await userEvent.keyboard('{Backspace}');
    expect(labels()).toEqual(['UI', 'api']);
  });

  it('saves typed labels that exist, and asks about one that doesn’t', async () => {
    const onClose = vi.fn();
    renderModal({ todo: { ...TODO, labels: ['ui'] }, allLabels: ['Backend', 'ui'], onClose });
    await userEvent.type(field(), 'backend, api');
    await userEvent.click(screen.getByTestId('tasks-edit-save'));
    expect(screen.getByRole('alert')).toHaveTextContent('or clear the text.');
    expect(field()).toHaveFocus();
    expect(rows()).toContain("Create 'Backend', 'api'");
    expect(todosApi.updateTodo).not.toHaveBeenCalled();

    await userEvent.type(field(), '{Backspace>5}');
    expect(screen.queryByRole('alert')).toBeNull();
    await userEvent.click(screen.getByTestId('tasks-edit-save'));
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(vi.mocked(todosApi.updateTodo).mock.calls[0]?.[2]).toMatchObject({ labels: ['ui', 'Backend'] });
  });

  it('closes the list with Escape and leaves the form open', async () => {
    const onClose = vi.fn();
    renderModal({ onClose });
    await userEvent.type(field(), 'auth');
    await userEvent.keyboard('{Escape}');
    expect(rows()).toEqual([]);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });
});

it('closes a bug as a duplicate without changing its type', async () => {
  renderModal({ todo: { ...TODO, type: 'bug' } });
  await userEvent.click(screen.getByTestId('tasks-edit-type'));
  expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([
    'Bug',
    'Feature',
    'Enhancement',
    'Documentation',
    'Question',
  ]);
  await userEvent.keyboard('{Escape}');
  await userEvent.click(screen.getByTestId('tasks-edit-status'));
  await userEvent.click(screen.getByRole('option', { name: 'Duplicate' }));
  expect(screen.getByTestId('tasks-edit-type')).toHaveTextContent('Bug');
  await userEvent.click(screen.getByTestId('tasks-edit-save'));
  expect(vi.mocked(todosApi.updateTodo).mock.calls[0]?.[2]).toMatchObject({
    status: 'done',
    resolution: 'duplicate',
    type: 'bug',
  });
});
