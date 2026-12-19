import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Project } from '@qlan-ro/mainframe-types';
import { TaskEditModal } from '../TaskEditModal';
import { useTodosStore } from '../../use-todos-store';
import { useUiPrefs } from '@/store/ui-prefs';
import * as todosApi from '@/lib/api/todos';
import type { Todo } from '@/lib/api/todos';

vi.mock('@/lib/api/todos', () => ({
  listTodos: vi.fn().mockResolvedValue([]),
  createTodo: vi.fn().mockResolvedValue({ id: 'new-task' }),
  updateTodo: vi.fn().mockResolvedValue(undefined),
  listAttachments: vi.fn().mockResolvedValue([]),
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

function renderModal(props: { todo?: Todo | null; projects?: Project[]; onClose?: () => void } = {}) {
  return render(
    <TaskEditModal
      port={31415}
      projectId="proj-1"
      todo={props.todo ?? null}
      allTodos={props.todo ? [props.todo] : []}
      allLabels={[]}
      projects={props.projects}
      onClose={props.onClose ?? vi.fn()}
    />,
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

describe('TaskEditModal — milestone', () => {
  it('sends a cleared milestone so the daemon removes it', async () => {
    renderModal({ todo: { ...TODO, milestone: 'v2' } });
    fireEvent.change(screen.getByTestId('tasks-edit-milestone'), { target: { value: '' } });
    fireEvent.click(screen.getByTestId('tasks-edit-save'));

    await waitFor(() =>
      expect(todosApi.updateTodo).toHaveBeenCalledWith(31415, 'task-1', expect.objectContaining({ milestone: '' })),
    );
  });
});
