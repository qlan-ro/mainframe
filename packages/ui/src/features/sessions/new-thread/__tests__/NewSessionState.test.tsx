/**
 * A new session's empty state (K11): what it says about the project and where
 * the session will run, what it offers, and that it follows the pickers, over
 * the real stores. Only the daemon, aui and the composer's focus are stubbed.
 */
import { beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { Todo } from '@/lib/api/todos';

const api = vi.hoisted(() => ({ listTodos: vi.fn(), getGitBranch: vi.fn() }));
vi.mock('@/lib/api/todos', () => ({ listTodos: api.listTodos }));
vi.mock('@/lib/api/git', () => ({ getGitBranch: api.getGitBranch }));
vi.mock('../../runtime/daemon-port-context', () => ({ useDaemonPort: () => 1 }));
const projects = vi.hoisted(() => ({ list: [] as { id: string; name: string; path?: string }[] }));
vi.mock('../../use-projects', () => ({ useProjects: () => ({ projects: projects.list }) }));
const focus = vi.hoisted(() => vi.fn());
vi.mock('@/features/chat/composer/focus-composer', () => ({ focusVisibleComposer: focus }));

const aui = vi.hoisted(() => ({
  text: '',
  threads: { threadItems: [] as unknown[], isLoading: false },
  switchToThread: vi.fn(),
  reload: vi.fn(),
}));
vi.mock('@assistant-ui/react', () => ({
  useAuiState: (sel: (s: unknown) => unknown) =>
    sel({ threadListItem: { id: 'local-1' }, threads: aui.threads, thread: { messages: [] } }),
  useAui: () => ({
    threads: { switchToThread: aui.switchToThread, reload: aui.reload },
    composer: {
      getState: () => ({ text: 'stale' }),
      __internal_getRuntime: () => ({ getState: () => ({ text: aui.text }) }),
      setText: (text: string) => {
        aui.text = text;
      },
    },
  }),
}));

import { useProjectBranches } from '@/features/chat/composer/strips/project-branches';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { keepMoved, movedKey } from '@/features/session-moves/moved-sessions';
import { useTodosStore } from '@/features/tasks/use-todos-store';
import { patchDraftConfig, setDraftConfig, useDraftConfigStore, type DraftCfg } from '../../runtime/draft-config';
import { useSessionListLoadState } from '../../runtime/list-load-state';
import { NewSessionState } from '../NewSessionState';

const DAY = 86_400_000;
const session = (id: string, over: Record<string, unknown> = {}, custom: Record<string, unknown> = {}) => ({
  id,
  remoteId: id,
  title: `Session ${id}`,
  status: 'regular',
  ...over,
  custom: {
    projectId: 'p1',
    updatedAt: Date.now() - DAY,
    displayStatus: 'idle',
    hasPending: false,
    noProject: false,
    ...custom,
  },
});
const todo = (number: number, over: Partial<Todo> = {}): Todo =>
  ({ id: `t${number}`, number, title: `Task ${number}`, status: 'open', created_at: '', ...over }) as Todo;

const draft = (over: Partial<DraftCfg> = {}) =>
  setDraftConfig('local-1', { projectId: 'p1', adapterId: 'claude', ...over });
const setProject = (projectId: string | null) => act(() => draft({ projectId }));
const heading = () => screen.getByRole('heading').textContent;
const where = () => screen.getByTestId('sessions-welcome-where').textContent;
const group = (name: 'recent' | 'tasks') => screen.queryByTestId(`sessions-welcome-${name}`);
const rows = (name: 'recent' | 'tasks') =>
  within(group(name)!)
    .getAllByRole('button')
    .map((row) => row.textContent);
const click = (id: string) => fireEvent.click(screen.getByTestId(`sessions-welcome-${id}`));

const patch = (change: Partial<DraftCfg>) => patchDraftConfig('local-1', change);
const UNNAMED = ['What’s next for mainframe?', 'Local checkout'] as const;

async function show() {
  render(<NewSessionState />);
  await act(async () => {});
}

beforeEach(() => {
  vi.clearAllMocks();
  aui.text = '';
  aui.threads = { threadItems: [], isLoading: false };
  projects.list = [
    { id: 'p1', name: 'mainframe' },
    { id: 'p2', name: 'ledger-api' },
  ];
  api.listTodos.mockResolvedValue([]);
  api.getGitBranch.mockResolvedValue({ branch: 'main' });
  useDraftConfigStore.setState({ drafts: new Map() });
  useTodosStore.setState({ entries: {} });
  useProjectBranches.setState({ byProject: {} });
  useSessionListLoadState.setState({ loaded: true, failed: false });
});

it('asks what is next for the project on its checkout, and offers nothing it does not have', async () => {
  draft();
  await show();
  expect(heading()).toBe('What’s next for mainframe?');
  expect(screen.getByTestId('sessions-welcome-tile')).toHaveTextContent('M');
  expect(where()).toBe('Local checkout on main');
  expect(screen.queryAllByRole('button')).toEqual([]);
});

it.each<[string, () => void, string]>([
  [
    'a new worktree',
    () => patch({ pendingWorktree: { baseBranch: 'main', branchName: 'x' } }),
    'New worktree from main',
  ],
  ['a worktree', () => patch({ worktreePath: '/r/wt', branchName: 'feat/x' }), 'Worktree feat/x'],
  ['a detached worktree', () => patch({ worktreePath: '/r/loose', branchName: 'detached' }), 'Worktree loose'],
  ['a temporary session', () => patch({ temporary: true }), 'Temporary session, deleted when closed'],
  [
    'another branch checked out',
    () => useProjectBranches.setState({ byProject: { p1: 'feat/x' } }),
    'Local checkout on feat/x',
  ],
])('follows the pickers to %s', async (_place, change, text) => {
  draft();
  await show();
  act(change);
  expect(where()).toBe(text);
});

it('updates the checkout branch immediately when the draft switches linked folders', async () => {
  projects.list = [{ id: 'p1', name: 'Layout', path: '/src/layout-site' }];
  api.getGitBranch.mockImplementation((_port: number, _id: string, scope?: { folder?: string }) => {
    if (scope?.folder === '/src/layout-print') return Promise.resolve({ branch: 'layout-print' });
    if (scope?.folder === '/src/layout-notes') return Promise.resolve({ branch: null });
    return Promise.resolve({ branch: 'layout-site' });
  });
  draft();
  await show();
  expect(where()).toBe('Local checkout on layout-site');

  act(() => patch({ boundProjectPath: '/src/layout-print' }));
  await act(async () => {});
  expect(api.getGitBranch).toHaveBeenLastCalledWith(1, 'p1', { folder: '/src/layout-print' });
  expect(where()).toBe('Local checkout on layout-print');

  act(() => patch({ boundProjectPath: '/src/layout-notes' }));
  await act(async () => {});
  expect(where()).toBe('Local checkout');
});

it.each<[string, () => void, string, string]>([
  ['the branch is not known yet', () => api.getGitBranch.mockReturnValue(new Promise(() => {})), ...UNNAMED],
  ['it could not be read', () => api.getGitBranch.mockRejectedValue(new Error('offline')), ...UNNAMED],
  ['it is not a repository', () => api.getGitBranch.mockResolvedValue({ branch: null }), ...UNNAMED],
  ['the project list loads', () => (projects.list = []), 'What’s next?', 'Local checkout on main'],
  [
    'no project was chosen',
    () => useDraftConfigStore.setState({ drafts: new Map() }),
    'What’s next?',
    'Choose a project to get started.',
  ],
  [
    'the choice was "No project"',
    () => draft({ projectId: null }),
    'What’s next?',
    'No project: the agent works without a repository',
  ],
  [
    'that session is temporary',
    () => draft({ projectId: null, temporary: true }),
    'What’s next?',
    'No project: a temporary session without a repository, deleted when closed',
  ],
])('names only what it knows while %s', async (_state, arrange, title, text) => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  draft();
  arrange();
  await show();
  expect(heading()).toBe(title);
  expect(where()).toBe(text);
});

it('updates the checkout branch immediately when the draft switches linked folders', async () => {
  projects.list = [{ id: 'p1', name: 'Layout', path: '/src/layout-site' }];
  api.getGitBranch.mockImplementation((_port: number, _id: string, scope?: { folder?: string }) => {
    if (scope?.folder === '/src/layout-print') return Promise.resolve({ branch: 'layout-print' });
    if (scope?.folder === '/src/layout-notes') return Promise.resolve({ branch: null });
    return Promise.resolve({ branch: 'layout-site' });
  });
  draft();
  await show();
  expect(where()).toBe('Local checkout on layout-site');

  act(() => patch({ boundProjectPath: '/src/layout-print' }));
  await act(async () => {});
  expect(api.getGitBranch).toHaveBeenLastCalledWith(1, 'p1', { folder: '/src/layout-print' });
  expect(where()).toBe('Local checkout on layout-print');

  act(() => patch({ boundProjectPath: '/src/layout-notes' }));
  await act(async () => {});
  expect(where()).toBe('Local checkout');
});

it('asks for a project without one, and lists nothing', async () => {
  aui.threads.threadItems = [session('scratch', {}, { noProject: true })];
  draft({ projectId: null });
  await show();
  expect(screen.getByTestId('sessions-welcome-tile')).toHaveTextContent('–');
  expect(screen.getByTestId('sessions-welcome')).toHaveTextContent('Pick a project below');
  expect(group('recent')).toBeNull();
  expect(api.listTodos).not.toHaveBeenCalled();
});

it('offers the project’s three most recent sessions, with their status or time', async () => {
  const now = Date.now();
  aui.threads.threadItems = [
    session('old', {}, { updatedAt: now - 9 * DAY }),
    session('idle', {}, { updatedAt: now - 3 * DAY }),
    session('running', {}, { updatedAt: now - DAY, displayStatus: 'working' }),
    session('waiting', {}, { updatedAt: now, displayStatus: 'waiting', hasPending: true }),
    session('task', {}, { updatedAt: now, delegation: { taskId: 't' }, parentChatId: 'idle' }),
    session('other', {}, { projectId: 'p2', updatedAt: now - DAY }),
    session('moved', {}, { updatedAt: now }),
    session('archived', { status: 'archived' }, { updatedAt: now }),
    { id: 'local-1', status: 'new' },
  ];
  keepMoved([movedKey(getActiveDaemon().id, 'moved')]);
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
