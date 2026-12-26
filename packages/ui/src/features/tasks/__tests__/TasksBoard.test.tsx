import { describe, it, expect, vi, beforeEach } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { Todo } from '@/lib/api/todos';

const mockRemove = vi.fn();
const mockMove = vi.fn();
const mockSetFilters = vi.fn();
// Stable identity: the board's load effect depends on it.
const mockLoad = vi.fn();
let mockTodos: Todo[] = [];
let mockLoading = false;
let mockError: string | null = null;
let mockFilters: TodoFilters;

vi.mock('../use-todos-store', () => ({
  useTodosStore: vi.fn((selector?: (s: unknown) => unknown) => {
    const state = {
      entries: {},
      load: mockLoad,
      filters: mockFilters,
      sort: { key: 'priority', dir: 'asc' },
      move: mockMove,
      remove: mockRemove,
      setFilters: mockSetFilters,
      setSort: vi.fn(),
    };
    return selector ? selector(state) : state;
  }),
  useMergedTodos: () => ({ todos: mockTodos, loading: mockLoading, error: mockError }),
  selectProjectTodos: () => () => ({ todos: [], loading: false, error: null }),
}));

const PROJECTS = [
  { id: 'proj-1', name: 'Mainframe', path: '/repos/mainframe' },
  { id: 'proj-2', name: 'Sidecar', path: '/repos/sidecar' },
];

vi.mock('@/features/sessions/use-projects', () => ({
  useProjects: () => ({ projects: PROJECTS, loading: false, reloadProjects: vi.fn(), removeProjectFromList: vi.fn() }),
}));

vi.mock('@/features/sessions/use-active-identity', () => ({
  useActiveIdentity: () => ({ projectId: null }),
}));

vi.mock('../../cloud/workspace', async (original) => ({
  ...(await original<typeof import('../../cloud/workspace')>()),
  useSharedWork: () => shared.work,
  refreshCloud: shared.refresh,
}));
vi.mock('../../projects/page/shared-library', () => ({
  useSharedLibraries: () => ({
    libraries: [{ project: ownerProject, members: [jamesMember, oliviaMember], artifacts: [], reviews: [] }],
  }),
}));
const shared = vi.hoisted(() => ({ work: null as object | null, refresh: vi.fn() }));

import { ConfirmDialogHost } from '@/components/overlays/ConfirmDialogHost';
import { SharedTaskDialog } from '../shared/SharedTaskDialog';
import { TasksBoard } from '../TasksBoard';
import { useTasksModal } from '../use-tasks-modal';
import { NO_FILTERS, type TodoFilters } from '../todos-filters';
import {
  createMockCloudApi,
  jamesMember,
  oliviaMember,
  ownerProject,
  sampleIssue,
} from '../../cloud-team/__tests__/fixtures';

function makeTodo(id: string, number: number, project_id: string): Todo {
  return {
    id,
    number,
    project_id,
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

const TODO_A = makeTodo('todo-a', 1, 'proj-1');
const TODO_B = makeTodo('todo-b', 2, 'proj-2');

function renderBoard(projectIds: string[]) {
  return render(
    <TooltipProvider>
      <TasksBoard port={31415} projectIds={projectIds} onStartSession={vi.fn()} />
      <SharedTaskDialog />
      <ConfirmDialogHost />
    </TooltipProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mockTodos = [];
  mockLoading = false;
  mockError = null;
  mockFilters = NO_FILTERS;
  shared.work = null;
  useTasksModal.setState({ edit: null, shared: null });
});

describe('TasksBoard — loading', () => {
  it('shows the loading placeholder only on the first load, not on a refetch (todo #225)', () => {
    mockLoading = true;
    const { unmount } = renderBoard(['proj-1']);
    expect(screen.getByTestId('tasks-board-loading')).toBeTruthy();
    expect(screen.queryByTestId('tasks-column-open')).toBeNull();
    unmount();

    mockTodos = [TODO_A];
    renderBoard(['proj-1']);
    expect(screen.queryByTestId('tasks-board-loading')).toBeNull();
    expect(screen.getByTestId('tasks-card-1')).toBeTruthy();
  });
});

describe('TasksBoard — tasks that did not load', () => {
  it('shows the error in place of the columns when nothing loaded', async () => {
    mockError = 'offline';
    renderBoard(['proj-1']);
    expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t load tasks.');
    expect(screen.queryByText('Nothing here')).toBeNull();
    mockLoad.mockClear();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(mockLoad).toHaveBeenCalledExactlyOnceWith(31415, 'proj-1');
  });

  it('gives no counts and calls no column empty when only some loaded', () => {
    mockError = 'offline';
    mockTodos = [TODO_A];
    renderBoard(['proj-1', 'proj-2']);
    expect(screen.getByTestId('tasks-card-1')).toBeVisible();
    expect(screen.getByTestId('tasks-column-done')).toHaveTextContent(/^Done$/);
  });
});

describe('TasksBoard — project scope', () => {
  it('one filtered project shows the GitHub control and no card avatars', () => {
    mockTodos = [TODO_A, TODO_B];
    mockFilters = { ...NO_FILTERS, projects: ['proj-1'] };
    renderBoard(['proj-1', 'proj-2']);
    expect(screen.getByTestId('tasks-github-link')).toBeInTheDocument();
    expect(screen.queryByTestId('tasks-card-project-1')).toBeNull();
  });

  it('a merged board shows every card avatar, and asks before it deletes a card in its own project', async () => {
    mockTodos = [TODO_A, TODO_B];
    renderBoard(['proj-1', 'proj-2']);
    expect(screen.getByTestId('tasks-card-project-1')).toBeInTheDocument();
    expect(screen.getByTestId('tasks-card-project-2')).toBeInTheDocument();

    await userEvent.click(screen.getByTestId('tasks-card-menu-2'));
    await userEvent.click(screen.getByTestId('tasks-card-delete-2'));
    expect(screen.getByRole('alertdialog')).toHaveAccessibleName('Delete “todo-b”?');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(mockRemove).not.toHaveBeenCalled();

    await userEvent.click(screen.getByTestId('tasks-card-menu-2'));
    await userEvent.click(screen.getByTestId('tasks-card-delete-2'));
    await userEvent.click(screen.getByRole('button', { name: 'Delete task' }));
    expect(mockRemove).toHaveBeenCalledExactlyOnceWith(31415, 'todo-b', 'proj-2');
  });
});

describe('TasksBoard — nothing to show', () => {
  it('says once that there are no tasks, and starts one', async () => {
    useTasksModal.getState().closeEdit();
    renderBoard(['proj-1']);
    expect(screen.getByTestId('tasks-board')).toHaveTextContent(/No tasks yet/);
    expect(screen.queryByText('Nothing here')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'New task' }));
    expect(useTasksModal.getState().edit).toEqual({ projectId: 'proj-1', todoId: null });
  });

  it('says that no task matches when the filters hide them all, and clears the filters', async () => {
    mockTodos = [TODO_A];
    mockFilters = { ...NO_FILTERS, search: 'nowhere' };
    renderBoard(['proj-1']);
    expect(screen.getByText('No tasks match')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(mockSetFilters).toHaveBeenCalledExactlyOnceWith(NO_FILTERS);
  });
});

describe('TasksBoard — drag and drop', () => {
  beforeEach(() => {
    mockTodos = [TODO_A, TODO_B];
    renderBoard(['proj-1', 'proj-2']);
  });

  it('highlights a column while dragged over, and a drop moves the dropped card in its own project', () => {
    const column = screen.getByTestId('tasks-column-in_progress');
    expect(screen.getByTestId('tasks-column-in_progress-empty')).toBeTruthy();
    expect(column.className).not.toContain('ring-primary');

    fireEvent.dragOver(column);
    expect(column.className).toContain('ring-primary');
    fireEvent.dragLeave(column);
    expect(column.className).not.toContain('ring-primary');

    fireEvent.dragOver(column);
    fireEvent.drop(column, { dataTransfer: { getData: (type: string) => (type === 'todo-id' ? 'todo-b' : '') } });
    expect(column.className).not.toContain('ring-primary');
    expect(mockMove).toHaveBeenCalledExactlyOnceWith(31415, 'todo-b', 'in_progress', 'proj-2');
  });

  it('moves the card that was dragged when two projects have a task with the same number', () => {
    cleanup();
    mockTodos = [TODO_A, makeTodo('twin', 1, 'proj-2')];
    renderBoard(['proj-1', 'proj-2']);
    const data = new Map<string, string>();
    const dataTransfer = {
      setData: (type: string, value: string) => void data.set(type, value),
      getData: (type: string) => data.get(type) ?? '',
    };
    fireEvent.dragStart(screen.getAllByTestId('tasks-card-1')[1]!, { dataTransfer });
    fireEvent.drop(screen.getByTestId('tasks-column-done'), { dataTransfer });
    expect(mockMove).toHaveBeenCalledExactlyOnceWith(31415, 'twin', 'done', 'proj-2');
  });

  it('names the dragged task on dragstart and dims the card until dragend, without setDragImage', () => {
    const card = screen.getByTestId('tasks-card-2');
    const dataTransfer = { setData: vi.fn() };
    fireEvent.dragStart(card, { dataTransfer });
    expect(dataTransfer.setData).toHaveBeenCalledWith('todo-id', 'todo-b');
    expect(card.className).toContain('opacity-50');

    fireEvent.dragEnd(card);
    expect(card.className).not.toContain('opacity-50');
  });

  it('passes a padded, sized wrapper around a rotated clone to setDragImage', () => {
    // The default ghost is snapshotted before React repaints, and setDragImage
    // captures only the element's own box, so rotated corners need padding.
    const card = screen.getByTestId('tasks-card-1');
    const setDragImage = vi.fn();
    fireEvent.dragStart(card, { dataTransfer: { setData: vi.fn(), setDragImage } });

    expect(setDragImage).toHaveBeenCalledTimes(1);
    const wrapper = setDragImage.mock.calls[0]![0] as HTMLElement;
    expect(wrapper).not.toBe(card);
    expect(wrapper.style.opacity).toBe('0.85');
    expect(wrapper.style.boxSizing).toBe('border-box');
    expect(wrapper.style.width).toMatch(/px$/);
    expect(wrapper.style.height).toMatch(/px$/);
    expect(wrapper.style.padding).toMatch(/px$/);
    const inner = wrapper.firstElementChild as HTMLElement;
    expect(inner).not.toBe(card);
    expect(inner.style.transform).toBe('rotate(-2deg)');
  });
});

describe('TasksBoard — project filter and shared tasks', () => {
  function share() {
    const updateIssue = vi.fn().mockResolvedValue(sampleIssue);
    const signal = new AbortController().signal;
    const account = { api: createMockCloudApi({ updateIssue }), profile: jamesMember, signal, transport: vi.fn() };
    const snapshot = { projects: [ownerProject], issues: [sampleIssue] };
    shared.work = { account, failed: false, snapshot, open: snapshot };
    return updateIssue;
  }

  it('lists shared tasks with their assignee, opens them, and moves one with its revision', async () => {
    const updateIssue = share();
    mockTodos = [TODO_A];
    renderBoard(['proj-1']);
    const card = within(screen.getByTestId('tasks-column-open')).getByRole('button', { name: /Finalize launch brief/ });
    expect(card).toHaveTextContent('Olivia');
    expect(within(screen.getByTestId('tasks-column-open')).getByText('2')).toBeVisible();

    fireEvent.drop(screen.getByTestId('tasks-column-done'), { dataTransfer: { getData: () => sampleIssue.id } });
    await waitFor(() => expect(shared.refresh).toHaveBeenCalled());
    expect(updateIssue).toHaveBeenCalledExactlyOnceWith(ownerProject.id, sampleIssue.id, {
      status: 'done',
      revision: sampleIssue.revision,
    });

    await userEvent.click(card);
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByRole('textbox', { name: 'Title' })).toHaveValue('Finalize launch brief');
  });

  it.each<[string, Partial<TodoFilters>, string[]]>([
    ['one project of this worker', { projects: ['proj-2'] }, ['todo-b']],
    ['a shared project', { projects: [ownerProject.id] }, [sampleIssue.title]],
    ['a project that has gone', { projects: ['gone'] }, [sampleIssue.title, 'todo-a', 'todo-b']],
    ['a type, which shared tasks do not have', { types: ['feature'] }, ['todo-a', 'todo-b']],
  ])('narrows to %s', (_, filters, titles) => {
    share();
    mockTodos = [TODO_A, TODO_B];
    mockFilters = { ...NO_FILTERS, ...filters };
    renderBoard(['proj-1', 'proj-2']);
    const column = screen.getByTestId('tasks-column-open');
    const shown = [sampleIssue.title, 'todo-a', 'todo-b'].filter((title) => within(column).queryByText(title));
    expect(shown).toEqual(titles);
  });

  it('says that tasks are missing, keeps the ones it has, and loads them again', async () => {
    mockTodos = [TODO_A];
    mockError = 'offline';
    renderBoard(['proj-1', 'proj-2']);
    expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t load every task.');
    expect(screen.getByTestId('tasks-card-1')).toBeVisible();
    mockLoad.mockClear();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(mockLoad.mock.calls).toEqual([
      [31415, 'proj-1'],
      [31415, 'proj-2'],
    ]);
  });
});
