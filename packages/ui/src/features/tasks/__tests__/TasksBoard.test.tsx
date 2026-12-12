import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { Todo } from '@/lib/api/todos';

const mockRemove = vi.fn();
const mockMove = vi.fn();
// Stable identity: the board's load effect depends on it.
const mockLoad = vi.fn();
let mockTodos: Todo[] = [];
let mockLoading = false;

vi.mock('../use-todos-store', () => ({
  useTodosStore: vi.fn((selector?: (s: unknown) => unknown) => {
    const state = {
      entries: {},
      load: mockLoad,
      filters: { types: [], priorities: [], labels: [], search: '' },
      sort: { key: 'priority', dir: 'asc' },
      move: mockMove,
      remove: mockRemove,
      setFilters: vi.fn(),
      setSort: vi.fn(),
    };
    return selector ? selector(state) : state;
  }),
  useMergedTodos: () => ({ todos: mockTodos, loading: mockLoading, error: null }),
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

import { TasksBoard } from '../TasksBoard';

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

function renderBoard(projectIds: string[], onClose?: () => void) {
  return render(
    <TooltipProvider>
      <TasksBoard port={31415} projectIds={projectIds} onStartSession={vi.fn()} onClose={onClose} />
    </TooltipProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mockTodos = [];
  mockLoading = false;
});

describe('TasksBoard — header and loading', () => {
  it('renders the close button only when onClose is given, and calls it', async () => {
    const onClose = vi.fn();
    const { rerender } = renderBoard(['proj-1']);
    expect(screen.queryByTestId('tasks-board-close')).toBeNull();

    rerender(
      <TooltipProvider>
        <TasksBoard port={31415} projectIds={['proj-1']} onStartSession={vi.fn()} onClose={onClose} />
      </TooltipProvider>,
    );
    await userEvent.click(screen.getByTestId('tasks-board-close'));
    expect(onClose).toHaveBeenCalledOnce();
  });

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

describe('TasksBoard — project scope', () => {
  it('a single project shows the GitHub control and no card avatars', () => {
    mockTodos = [TODO_A];
    renderBoard(['proj-1']);
    expect(screen.getByTestId('tasks-github-link')).toBeInTheDocument();
    expect(screen.queryByTestId('tasks-card-project-1')).toBeNull();
  });

  it('a merged board shows every card avatar and deletes with the card’s own project', async () => {
    mockTodos = [TODO_A, TODO_B];
    renderBoard(['proj-1', 'proj-2']);
    expect(screen.getByTestId('tasks-card-project-1')).toBeInTheDocument();
    expect(screen.getByTestId('tasks-card-project-2')).toBeInTheDocument();

    await userEvent.click(screen.getByTestId('tasks-card-delete-2'));
    expect(mockRemove).toHaveBeenCalledExactlyOnceWith(31415, 'todo-b', 'proj-2');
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
    fireEvent.drop(column, { dataTransfer: { getData: () => '2' } });
    expect(column.className).not.toContain('ring-primary');
    expect(mockMove).toHaveBeenCalledExactlyOnceWith(31415, 'todo-b', 'in_progress', 'proj-2');
  });

  it('writes the todo number on dragstart and dims the card until dragend, without setDragImage', () => {
    const card = screen.getByTestId('tasks-card-2');
    const dataTransfer = { setData: vi.fn() };
    fireEvent.dragStart(card, { dataTransfer });
    expect(dataTransfer.setData).toHaveBeenCalledWith('todo-number', '2');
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
