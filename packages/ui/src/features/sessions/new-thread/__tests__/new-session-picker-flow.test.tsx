/**
 * J02 / D49 end-to-end UI flow over real draft, filter, picker, welcome and
 * footer-composer components. Only assistant-ui, the heavy Composer card and
 * daemon API calls are stubbed.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { AdapterInfo } from '@qlan-ro/mainframe-types';
import { TooltipProvider } from '@/components/ui/tooltip';

const aui = vi.hoisted(() => {
  const state = {
    mainThreadId: 'chat-7',
    newThreadId: '__LOCALID_1' as string | null,
    status: 'regular' as 'regular' | 'new',
    listeners: new Set<() => void>(),
  };
  const notify = () => state.listeners.forEach((fn) => fn());
  const threads = {
    getState: () => ({ mainThreadId: state.mainThreadId, newThreadId: state.newThreadId }),
    switchToNewThread: async () => {
      state.mainThreadId = '__LOCALID_1';
      state.newThreadId = '__LOCALID_1';
      state.status = 'new';
      notify();
    },
    switchToThread: (id: string) => {
      state.mainThreadId = id;
      state.status = id.startsWith('__LOCALID_') ? 'new' : 'regular';
      notify();
    },
    reload: vi.fn(),
    thread: () => ({ composer: () => ({ setText: vi.fn() }) }),
  };
  return { state, threads, notify };
});

vi.mock('@assistant-ui/react', async () => {
  const { useSyncExternalStore } = await import('react');
  return {
    useAui: () => ({ threads: aui.threads, composer: { getState: () => ({ text: '' }), setText: vi.fn() } }),
    useAuiState: (select: (s: unknown) => unknown) => {
      useSyncExternalStore(
        (cb) => {
          aui.state.listeners.add(cb);
          return () => aui.state.listeners.delete(cb);
        },
        () => `${aui.state.mainThreadId}:${aui.state.newThreadId}:${aui.state.status}`,
      );
      return select({
        threads: {
          mainThreadId: aui.state.mainThreadId,
          newThreadId: aui.state.newThreadId,
          threadItems: [],
          isLoading: false,
        },
        threadListItem: {
          id: aui.state.mainThreadId,
          remoteId: aui.state.status === 'regular' ? aui.state.mainThreadId : undefined,
          status: aui.state.status,
        },
        thread: { messages: [] },
      });
    },
  };
});

vi.mock('@/lib/api/settings', () => ({ getProviderSettings: vi.fn(async () => ({})) }));
vi.mock('@/lib/api/adapters', () => ({ getEffectiveModel: vi.fn(async () => null) }));
vi.mock('@/lib/api/todos', () => ({ listTodos: vi.fn(async () => []) }));
vi.mock('@/lib/api/git', () => ({ getGitBranch: vi.fn(async () => ({ branch: 'main' })) }));
vi.mock('../../use-projects', () => ({
  useProjects: () => ({
    projects: [
      { id: 'proj-a', name: 'Alpha', path: '/repos/alpha' },
      { id: 'proj-b', name: 'Northwind', path: '/repos/northwind' },
    ],
  }),
}));
vi.mock('@/features/chat/composer/Composer', () => ({
  Composer: () => <div data-testid="chat-composer" />,
}));
vi.mock('@/features/chat/composer/strips/BottomStrip', () => ({ BottomStrip: () => null }));
vi.mock('@/features/chat/composer/strips/DraftBranchPicker', () => ({ DraftBranchPicker: () => null }));
vi.mock('@/features/chat/orchestration/AgentOutboxChip', () => ({ AgentOutboxChip: () => null }));
vi.mock('@/features/chat/thread/DegradedChatCard', () => ({ DegradedChatCard: () => null }));
vi.mock('@/features/chat/runtime/chat-extras', () => ({
  useChatExtras: () => undefined,
  useChatExtrasSelector: () => false,
}));

import { DesktopThreadComposer } from '@/features/chat/thread/DesktopThreadComposer';
import { seedAdapters } from '@/store/adapters';
import { useSessionFilters } from '@/store/session-filters';
import { DaemonPortProvider } from '../../runtime/daemon-port-context';
import { getDraftConfig, useDraftConfigStore } from '../../runtime/draft-config';
import { useActiveIdentity } from '../../use-active-identity';
import { NewSessionState } from '../NewSessionState';
import { resetNewThreadDraft } from '../reset-new-thread-draft';
import { useStartNewSession } from '../use-start-new-session';

function Harness() {
  const startNewSession = useStartNewSession();
  const identity = useActiveIdentity();
  return (
    <TooltipProvider>
      <button type="button" data-testid="global-new-session" onClick={startNewSession}>
        New session
      </button>
      <span data-testid="active-project">{identity.projectId ?? 'none'}</span>
      <NewSessionState />
      <DesktopThreadComposer variant="main" readOnly={false} />
    </TooltipProvider>
  );
}

beforeEach(() => {
  aui.state.mainThreadId = 'chat-7';
  aui.state.newThreadId = '__LOCALID_1';
  aui.state.status = 'regular';
  seedAdapters([
    {
      id: 'claude',
      name: 'Claude',
      installed: true,
      models: [{ id: 'sonnet', label: 'Sonnet' }],
    } as unknown as AdapterInfo,
  ]);
  resetNewThreadDraft('__LOCALID_1');
  useDraftConfigStore.setState({ drafts: new Map() });
  useSessionFilters.setState({ filterProjectIds: new Set(['proj-a']) });
});

it('opens Choose a project with no composer, composes after picking a project or No project, and resets from another draft', async () => {
  render(
    <DaemonPortProvider port={31415}>
      <Harness />
    </DaemonPortProvider>,
  );

  // 1. Global New session from an existing chat while filtered to Alpha.
  fireEvent.click(screen.getByTestId('global-new-session'));
  await waitFor(() => expect(screen.getByTestId('welcome-project')).toHaveTextContent('Choose a project'));
  expect(screen.getByTestId('sessions-welcome-where')).toHaveTextContent('Choose a project to get started.');
  expect(screen.queryByTestId('chat-composer')).toBeNull();
  expect(screen.getByTestId('active-project')).toHaveTextContent('none');
  expect(useSessionFilters.getState().filterProjectIds).toEqual(new Set(['proj-a']));

  // 2. Pick Northwind -> composer appears.
  fireEvent.pointerDown(screen.getByTestId('welcome-project'), { button: 0 });
  fireEvent.click(screen.getByTestId('welcome-project-proj-b'));
  await waitFor(() => expect(screen.getByTestId('chat-composer')).toBeInTheDocument());
  expect(getDraftConfig('__LOCALID_1')?.projectId).toBe('proj-b');
  expect(screen.getByRole('heading')).toHaveTextContent('What’s next for Northwind?');
  expect(screen.getByTestId('active-project')).toHaveTextContent('proj-b');

  // 3. Global New session from the Northwind draft -> back to Choose a project, no composer, no leaked project.
  act(() => useSessionFilters.setState({ filterProjectIds: new Set(['proj-a']) }));
  fireEvent.click(screen.getByTestId('global-new-session'));
  await waitFor(() => expect(screen.getByTestId('welcome-project')).toHaveTextContent('Choose a project'));
  expect(screen.queryByTestId('chat-composer')).toBeNull();
  expect(screen.getByTestId('active-project')).toHaveTextContent('none');
  expect(useSessionFilters.getState().filterProjectIds).toEqual(new Set(['proj-a']));

  // 4. Pick No project -> composer appears and sidebar filter stays intact.
  fireEvent.pointerDown(screen.getByTestId('welcome-project'), { button: 0 });
  fireEvent.click(screen.getByTestId('welcome-project-picker-no-project'));
  await waitFor(() => expect(screen.getByTestId('chat-composer')).toBeInTheDocument());
  expect(getDraftConfig('__LOCALID_1')?.projectId).toBeNull();
  expect(screen.getByTestId('sessions-welcome-where')).toHaveTextContent(
    'No project: the agent works without a repository',
  );
  expect(useSessionFilters.getState().filterProjectIds).toEqual(new Set(['proj-a']));
});
