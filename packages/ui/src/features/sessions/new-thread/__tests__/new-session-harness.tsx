/** A new session's empty state over the real stores. Only the daemon, aui and the composer's focus are stubbed. */
import { vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { Todo } from '@/lib/api/todos';

const api = vi.hoisted(() => ({ listTodos: vi.fn(), listPairs: vi.fn(), getGitBranch: vi.fn() }));
vi.mock('@/lib/api/todos', () => ({ listTodos: api.listTodos }));
vi.mock('@/lib/api/todos-github', () => ({ listPairs: api.listPairs }));
vi.mock('@/lib/api/git', () => ({ getGitBranch: api.getGitBranch }));
vi.mock('../../runtime/daemon-port-context', () => ({ useDaemonPort: () => 1 }));
const projects = vi.hoisted(() => ({ list: [] as { id: string; name: string; path?: string }[] }));
vi.mock('../use-select-draft-project', () => ({ useSelectDraftProject: () => setProject }));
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
import { useTodosStore } from '@/features/tasks/use-todos-store';
import { useDirectory } from '../../../projects/bot-listings';
import { patchDraftConfig, setDraftConfig, useDraftConfigStore, type DraftCfg } from '../../runtime/draft-config';
import { useSessionListLoadState } from '../../runtime/list-load-state';
import { NewSessionState } from '../NewSessionState';

export { api, aui, focus, projects };

export const DAY = 86_400_000;
export const session = (id: string, over: Record<string, unknown> = {}, custom: Record<string, unknown> = {}) => ({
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
export const todo = (number: number, over: Partial<Todo> = {}): Todo =>
  ({ id: `t${number}`, number, title: `Task ${number}`, status: 'open', created_at: '', ...over }) as Todo;

export const draft = (over: Partial<DraftCfg> = {}) =>
  setDraftConfig('local-1', { projectId: 'p1', adapterId: 'claude', ...over });
export const setProject = (projectId: string | null) => act(() => draft({ projectId }));
export const heading = () => screen.getByRole('heading').textContent;
export const where = () => screen.getByTestId('sessions-welcome-where').textContent;
export const group = (name: 'recent' | 'tasks') => screen.queryByTestId(`sessions-welcome-${name}`);
export const rows = (name: 'recent' | 'tasks') =>
  within(group(name)!)
    .getAllByRole('button')
    .map((row) => row.textContent);
export const click = (id: string) => fireEvent.click(screen.getByTestId(`sessions-welcome-${id}`));

export const draftTask = () => useDraftConfigStore.getState().drafts.get('local-1')?.task;
export const patch = (change: Partial<DraftCfg>) => patchDraftConfig('local-1', change);

export async function show() {
  render(<NewSessionState />);
  await act(async () => {});
}

export function resetNewSession() {
  vi.clearAllMocks();
  aui.text = '';
  aui.threads = { threadItems: [], isLoading: false };
  projects.list = [
    { id: 'p1', name: 'mainframe' },
    { id: 'p2', name: 'ledger-api' },
  ];
  api.listTodos.mockResolvedValue([]);
  api.listPairs.mockResolvedValue([]);
  api.getGitBranch.mockResolvedValue({ branch: 'main' });
  useDraftConfigStore.setState({ drafts: new Map() });
  useDirectory.setState({ entries: new Map() });
  useTodosStore.setState({ entries: {} });
  useProjectBranches.setState({ byProject: {} });
  useSessionListLoadState.setState({ loaded: true, failed: false });
}
