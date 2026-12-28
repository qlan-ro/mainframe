/** What a new session's empty state (K11) says about the project and where the session will run, following the pickers. */
// First, because it holds the mocks.
import {
  aui,
  api,
  projects,
  session,
  draft,
  heading,
  where,
  group,
  patch,
  show,
  resetNewSession,
} from './new-session-harness';
import { beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, screen } from '@testing-library/react';
import { useProjectBranches } from '@/features/chat/composer/strips/project-branches';
import { useDraftConfigStore } from '../../runtime/draft-config';

const UNNAMED = ['What’s next for mainframe?', 'This Mac'] as const;

beforeEach(resetNewSession);

it('asks what is next for the project on its checkout, and offers nothing it does not have', async () => {
  draft();
  await show();
  expect(heading()).toBe('What’s next for mainframe?');
  expect(screen.getByTestId('sessions-welcome-tile')).toHaveTextContent('M');
  expect(where()).toBe('This Mac on main');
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
    'This Mac on feat/x',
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
  expect(where()).toBe('This Mac on layout-site');

  act(() => patch({ boundProjectPath: '/src/layout-print' }));
  await act(async () => {});
  expect(api.getGitBranch).toHaveBeenLastCalledWith(1, 'p1', { folder: '/src/layout-print' });
  expect(where()).toBe('This Mac on layout-print');

  act(() => patch({ boundProjectPath: '/src/layout-notes' }));
  await act(async () => {});
  expect(where()).toBe('This Mac');
});

it.each<[string, () => void, string, string]>([
  ['the branch is not known yet', () => api.getGitBranch.mockReturnValue(new Promise(() => {})), ...UNNAMED],
  ['it could not be read', () => api.getGitBranch.mockRejectedValue(new Error('offline')), ...UNNAMED],
  ['it is not a repository', () => api.getGitBranch.mockResolvedValue({ branch: null }), ...UNNAMED],
  ['the project list loads', () => (projects.list = []), 'What’s next?', 'This Mac on main'],
  [
    'no project was chosen',
    () => useDraftConfigStore.setState({ drafts: new Map() }),
    'What’s next?',
    'Choose a project. You can write first.',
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

it('asks for a project without one, and lists nothing', async () => {
  aui.threads.threadItems = [session('scratch', {}, { noProject: true })];
  draft({ projectId: null });
  await show();
  expect(screen.getByTestId('sessions-welcome-tile')).toHaveTextContent('–');
  expect(screen.getByTestId('sessions-welcome')).toHaveTextContent('Pick a project below');
  expect(group('recent')).toBeNull();
  expect(api.listTodos).not.toHaveBeenCalled();
});

it('picks a recent project from above the unscoped draft', async () => {
  await show();
  fireEvent.click(screen.getByTestId('sessions-welcome-project-p2'));
  expect(heading()).toBe('What’s next for ledger-api?');
});
