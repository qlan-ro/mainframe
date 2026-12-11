import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { Todo } from '@/lib/api/todos';
import { TooltipProvider } from '@/components/ui/tooltip';
import { SidebarProvider } from '@/components/ui/sidebar';
import { useSessionFilters } from '@/store/session-filters';
import { useTasksModal } from '../../use-tasks-modal';
import { useTodosStore } from '../../use-todos-store';

vi.mock('@/lib/api/todos', () => ({
  listTodos: vi.fn(),
  createTodo: vi.fn(),
  updateTodo: vi.fn(),
  moveTodo: vi.fn(),
  deleteTodo: vi.fn(),
  uploadAttachment: vi.fn(),
}));

vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({ useDaemonPort: () => 31415 }));

let mockProjects: { id: string; name: string }[] = [
  { id: 'proj-1', name: 'Mainframe' },
  { id: 'proj-2', name: 'Sidecar' },
];
vi.mock('@/features/sessions/use-projects', () => ({
  useProjects: () => ({
    projects: mockProjects,
    loading: false,
    reloadProjects: vi.fn(),
    removeProjectFromList: vi.fn(),
  }),
}));
vi.mock('@/features/sessions/use-active-identity', () => ({
  useActiveIdentity: () => ({ projectId: null }),
}));
vi.mock('@/features/sessions/use-add-project', () => ({ useAddProject: () => vi.fn() }));
vi.mock('@/features/sessions/use-remove-project', () => ({ useRemoveProject: () => vi.fn() }));
// The scope strip orders projects by session activity, read from the assistant-ui runtime.
vi.mock('@assistant-ui/react', () => {
  const threadItems: never[] = [];
  return {
    useAuiState: (sel: (s: { threads: { threadItems: never[] } }) => unknown) => sel({ threads: { threadItems } }),
  };
});

const startTodoSession = vi.fn();
vi.mock('../../use-start-todo-session', () => ({
  useStartTodoSession: () => startTodoSession,
}));

const { TasksSidebarList } = await import('../TasksSidebarList');
const todosApi = await import('@/lib/api/todos');

function makeTodo(over: Partial<Todo> & { id: string; number: number }): Todo {
  return {
    project_id: 'proj-1',
    title: 'Default title',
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
    ...over,
  };
}

function Wrapper({ children }: { children: ReactNode }) {
  return (
    <SidebarProvider>
      <TooltipProvider>{children}</TooltipProvider>
    </SidebarProvider>
  );
}
const render_ = () => render(<TasksSidebarList />, { wrapper: Wrapper });

beforeEach(() => {
  vi.clearAllMocks();
  mockProjects = [
    { id: 'proj-1', name: 'Mainframe' },
    { id: 'proj-2', name: 'Sidecar' },
  ];
  vi.mocked(todosApi.listTodos).mockResolvedValue([]);
  useSessionFilters.setState({ filterProjectIds: new Set() });
  useTasksModal.setState({ quickOpen: false, edit: null });
  useTodosStore.setState({ entries: {} });
});

describe('TasksSidebarList — empty scope', () => {
  it('shows the scope strip, loads every project and merges their rows with avatars', async () => {
    vi.mocked(todosApi.listTodos).mockImplementation((_port, projectId) =>
      Promise.resolve([
        makeTodo({ id: `t-${projectId}`, number: projectId === 'proj-1' ? 1 : 2, project_id: projectId }),
      ]),
    );
    render_();
    expect(screen.getByTestId('sessions-scope-strip')).toBeInTheDocument();
    expect(screen.queryByTestId('tasks-sidebar-project-pick')).toBeNull();

    await screen.findByTestId('tasks-sidebar-row-1');
    expect(todosApi.listTodos).toHaveBeenCalledWith(31415, 'proj-1');
    expect(todosApi.listTodos).toHaveBeenCalledWith(31415, 'proj-2');
    expect(screen.getByTestId('tasks-sidebar-row-2')).toBeInTheDocument();
    expect(screen.getByTestId('tasks-sidebar-row-project-1')).toBeInTheDocument();
    expect(screen.getByTestId('tasks-sidebar-row-project-2')).toBeInTheDocument();
  });

  it('"New task" opens the create form, defaulted to the first scoped project', () => {
    render_();
    fireEvent.click(screen.getByTestId('tasks-sidebar-new'));
    expect(useTasksModal.getState().edit).toEqual({ projectId: 'proj-1', todoId: null });
  });
});

describe('TasksSidebarList — a sole scoped project', () => {
  beforeEach(() => {
    useSessionFilters.setState({ filterProjectIds: new Set(['proj-1']) });
  });

  it('loads only that project and groups rows, with Done collapsed and no avatars', async () => {
    vi.mocked(todosApi.listTodos).mockResolvedValue([
      makeTodo({ id: 't-1', number: 1, status: 'open' }),
      makeTodo({ id: 't-2', number: 2, status: 'in_progress' }),
      makeTodo({ id: 't-3', number: 3, status: 'done' }),
    ]);
    render_();

    await screen.findByTestId('tasks-sidebar-row-1');
    expect(todosApi.listTodos).toHaveBeenCalledExactlyOnceWith(31415, 'proj-1');
    expect(screen.queryByTestId('tasks-sidebar-row-project-1')).toBeNull();
    expect(screen.getByTestId('tasks-sidebar-row-2')).toBeInTheDocument();
    expect(screen.queryByTestId('tasks-sidebar-row-3')).toBeNull();
    expect(screen.getByTestId('tasks-sidebar-group-toggle-Done')).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(screen.getByTestId('tasks-sidebar-group-toggle-Done'));
    expect(screen.getByTestId('tasks-sidebar-row-3')).toBeInTheDocument();
  });

  it('a row opens the edit modal and its Start action starts a session, both in the row’s project', async () => {
    vi.mocked(todosApi.listTodos).mockResolvedValue([makeTodo({ id: 't-1', number: 1, status: 'open' })]);
    render_();

    await screen.findByTestId('tasks-sidebar-row-1');
    fireEvent.click(screen.getByTestId('tasks-sidebar-row-1'));
    expect(useTasksModal.getState().edit).toEqual({ projectId: 'proj-1', todoId: 't-1' });

    fireEvent.click(screen.getByTestId('tasks-sidebar-start-1'));
    expect(startTodoSession).toHaveBeenCalledWith('t-1', 'proj-1', 'open');
  });
});
