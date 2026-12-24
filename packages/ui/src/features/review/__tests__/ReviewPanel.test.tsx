import { beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useOverlaysStore } from '@/store/overlays';
import { onSurfaceIntent } from '@/store/surface-intents';
import { ReviewPanel } from '../ReviewPanel';

const git = vi.hoisted(() => ({
  getGitStatus: vi.fn(),
  getWorkingStat: vi.fn(),
  getGitBranch: vi.fn(),
  getBranchDiffs: vi.fn(),
  getWorkingDiff: vi.fn(),
  gitCommit: vi.fn(),
}));
const files = vi.hoisted(() => ({ getSessionFiles: vi.fn(), getSessionDiff: vi.fn() }));
const identity = vi.hoisted(() => ({ current: {} }));

vi.mock('@/lib/api/git', () => git);
vi.mock('@/lib/api/files', async (orig) => ({ ...(await orig<object>()), ...files }));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({ useDaemonPort: () => 31415 }));
vi.mock('@/features/sessions/use-active-identity', () => ({ useActiveIdentity: () => identity.current }));
vi.mock('@/features/chat/runtime/use-active-thread-id', () => ({ useActiveThreadId: () => 'chat-1' }));
vi.mock('@/features/editor/inline-comments/use-send-review', () => ({ useSendReview: () => vi.fn() }));
vi.mock('@/features/editor/CmDiffEditor', () => ({
  CmDiffEditor: (props: { original: string; modified: string }) => (
    <div data-testid="diff">
      {props.original} → {props.modified}
    </div>
  ),
}));

const byId = (id: string) => screen.getByTestId(`review-${id}`);
const missing = (id: string | RegExp) => expect(screen.queryByTestId(id)).toBeNull();
const click = (id: string) => userEvent.click(byId(id));
const setOpen = (open: boolean) => act(() => useOverlaysStore.getState().setReviewOpen(open));
// Radix tabs activate on mouse-down, not on click.
const chooseScope = (scope: string) => fireEvent.mouseDown(byId(`scope-${scope}`));
const rows = () => screen.getAllByTestId(/^review-file-row-/).map((row) => row.textContent);

async function openReview() {
  render(<ReviewPanel />);
  setOpen(true);
  await screen.findByTestId('diff');
}

beforeEach(() => {
  vi.clearAllMocks();
  setOpen(false);
  identity.current = { projectId: 'proj-1', chatId: 'chat-1', noProject: false };
  git.getGitStatus.mockResolvedValue([
    { path: 'src/a.ts', status: 'M' },
    { path: 'README.md', status: '??' },
  ]);
  const stat = { path: 'src/a.ts', additions: 18, deletions: 7 };
  git.getWorkingStat.mockResolvedValue({ files: [stat], totalAdditions: 18, totalDeletions: 7 });
  git.getGitBranch.mockResolvedValue({ branch: 'feat/x' });
  git.getWorkingDiff.mockResolvedValue({ original: 'old', modified: 'new', diff: '', source: 'git' });
});

it('reads nothing until it opens, then shows the working tree against HEAD, first file selected', async () => {
  render(<ReviewPanel />);
  missing('review-modal');
  expect(git.getGitStatus).not.toHaveBeenCalled();

  setOpen(true);
  expect(await screen.findByTestId('diff')).toHaveTextContent('old → new');
  expect(git.getGitStatus).toHaveBeenCalledExactlyOnceWith(31415, 'proj-1', 'chat-1');
  expect(files.getSessionFiles).not.toHaveBeenCalled();
  expect(git.getBranchDiffs).not.toHaveBeenCalled();
  expect(git.getWorkingDiff).toHaveBeenCalledExactlyOnceWith(31415, 'proj-1', 'src/a.ts', { chatId: 'chat-1' });

  const tabs = within(screen.getByRole('tablist', { name: 'Change scope' })).getAllByRole('tab');
  expect(tabs.map((tab) => [tab.textContent, tab.ariaSelected])).toEqual([
    ['Session', 'false'],
    ['Uncommitted', 'true'],
    ['Branch', 'false'],
  ]);
  expect(screen.getByText('Changed files')).toBeInTheDocument();
  expect(rows()).toEqual(['Ma.tssrc', 'AREADME.md']);
  expect(byId('file-row-src/a.ts')).toHaveClass('bg-chrome-selected');
  expect(byId('file-row-README.md')).not.toHaveClass('bg-chrome-selected');
  expect(byId('file-counts').textContent).toBe('2 files · +18 −7');
  expect(byId('file-toolbar-stat').textContent).toBe('+18−7');
  expect(screen.getAllByTestId(/^review-file-stat-/)).toHaveLength(2);
});

it('reads the open diff again when the files are read again, showing the old one until then', async () => {
  await openReview();
  let arrive!: (diff: object) => void;
  git.getWorkingDiff.mockReturnValueOnce(new Promise((done) => (arrive = done)));
  await act(async () => window.dispatchEvent(new Event('focus')));
  await waitFor(() => expect(git.getWorkingDiff).toHaveBeenCalledTimes(2));
  expect(screen.getByTestId('diff')).toHaveTextContent('old → new');
  await act(async () => arrive({ original: 'old', modified: 'edited again' }));
  expect(screen.getByTestId('diff')).toHaveTextContent('old → edited again');
});

it('lists what the session edited and diffs its own edits, saying when git had to stand in', async () => {
  files.getSessionFiles.mockResolvedValue([
    { path: 'src/created.ts', status: 'added' },
    { path: 'src/committed.ts', status: 'modified' },
    { path: 'src/gone.ts', status: 'deleted' },
    { path: 'src/moved.ts', status: 'renamed' },
  ]);
  files.getSessionDiff.mockResolvedValueOnce({ original: 'before', modified: 'after', source: 'session' });
  files.getSessionDiff.mockResolvedValueOnce({ original: 'head', modified: 'working', source: 'git' });
  await openReview();
  chooseScope('session');

  await waitFor(() => expect(screen.getByTestId('diff')).toHaveTextContent('before → after'));
  expect(files.getSessionFiles).toHaveBeenCalledWith(31415, 'chat-1');
  expect(files.getSessionDiff).toHaveBeenCalledWith(31415, 'chat-1', 'src/created.ts');
  expect(git.getWorkingDiff).toHaveBeenCalledTimes(1);
  expect(rows()).toEqual(['Acreated.tssrc', 'Mcommitted.tssrc', 'Dgone.tssrc', 'Rmoved.tssrc']);
  expect(byId('file-counts').textContent).toBe('4 files');
  missing(/^review-file-(toolbar-stat$|stat-)/);
  missing('review-session-diff-fallback');

  await click('file-row-src/committed.ts');
  expect(await screen.findByTestId('review-session-diff-fallback')).toBeInTheDocument();
  expect(screen.getByTestId('diff')).toHaveTextContent('head → working');
});

it('compares the branch with its merge base, and starts on Uncommitted again when reopened', async () => {
  git.getBranchDiffs.mockResolvedValue({
    branch: 'feat/x',
    baseBranch: 'main',
    mergeBase: 'abc1234def',
    files: [{ path: 'src/new-name.ts', status: 'R', oldPath: 'src/old-name.ts' }],
  });
  await openReview();
  chooseScope('branch');

  expect((await screen.findByTestId('review-scope-compare-line')).textContent).toBe('feat/x ↔ main · abc1234');
  expect(git.getBranchDiffs).toHaveBeenCalledWith(31415, 'proj-1', 'chat-1');
  expect(git.getWorkingDiff).toHaveBeenLastCalledWith(31415, 'proj-1', 'src/new-name.ts', {
    chatId: 'chat-1',
    base: 'abc1234def',
    oldPath: 'src/old-name.ts',
  });
  expect(rows()).toEqual(['Rnew-name.tssrc']);
  expect(byId('file-counts').textContent).toBe('1 file');
  // A commit takes every uncommitted file, not the ones this scope lists.
  missing('review-commit-submit');
  missing(/^review-file-(toolbar-stat$|stat-)/);

  setOpen(false);
  setOpen(true);
  await waitFor(() => expect(byId('scope-uncommitted')).toHaveAttribute('aria-selected', 'true'));
});

it('counts the viewed files, marks them in the list and warns about the rest', async () => {
  await openReview();
  expect(byId('viewed-counter')).toHaveTextContent('0/2 viewed');
  expect(byId('commit-unviewed-warning')).toHaveTextContent(/^2 files not viewed$/);
  expect(byId('viewed-toggle')).toHaveTextContent('Mark viewed');
  expect(byId('viewed-toggle').querySelector('svg')).toBeNull();
  expect(screen.getByText('src/')).toBeInTheDocument();
  await click('viewed-toggle');
  expect(byId('viewed-toggle')).toHaveAttribute('aria-pressed', 'true');
  expect(byId('viewed-toggle')).toHaveTextContent(/^Viewed$/);
  expect(byId('viewed-toggle').querySelector('svg')).toBeInTheDocument();

  await click('file-row-README.md');
  expect(byId('viewed-toggle')).toHaveAttribute('aria-pressed', 'false');
  expect(screen.queryByText(/\/$/)).toBeNull();
  expect(byId('viewed-counter')).toHaveTextContent('1/2 viewed');
  expect(screen.getByText('a.ts')).toHaveClass('line-through');
  expect(within(byId('file-row-README.md')).getByText('README.md')).not.toHaveClass('line-through');

  await click('viewed-toggle');
  expect(byId('viewed-counter')).toHaveTextContent('2/2 viewed');
  missing('review-commit-unviewed-warning');
});

it('commits with the typed message, showing progress, a failure and the committed state', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  let fail!: (error: Error) => void;
  git.gitCommit.mockReturnValueOnce(new Promise((_, reject) => (fail = reject))).mockResolvedValue({ commit: 'abc' });
  await openReview();
  expect(byId('commit-submit')).toHaveTextContent('Commit 2 files');
  expect(byId('commit-submit')).toBeDisabled();
  await userEvent.type(byId('commit-input'), '   ');
  expect(byId('commit-submit')).toBeDisabled();

  await click('commit-suggestion-feat');
  await userEvent.type(byId('commit-input'), 'do the thing');
  await click('commit-submit');
  expect(git.gitCommit).toHaveBeenCalledExactlyOnceWith(31415, 'proj-1', 'feat: do the thing', 'chat-1');
  expect(byId('commit-submit')).toHaveTextContent('Committing…');
  expect(byId('commit-submit')).toBeDisabled();

  await act(async () => fail(new Error('nothing to commit')));
  expect(byId('commit-error')).toHaveTextContent('nothing to commit');
  git.getGitStatus.mockResolvedValue([]);
  git.getWorkingStat.mockResolvedValue({ files: [], totalAdditions: 0, totalDeletions: 0 });
  await click('commit-submit');
  expect(screen.getByText('Changes committed')).toBeInTheDocument();
  expect(await screen.findByText('No changes to review')).toBeInTheDocument();
  expect(screen.getByText('2 files · 25 lines')).toBeInTheDocument();
  missing(/^review-commit-(input|submit|error)$/);
  await click('commit-done');
  expect(useOverlaysStore.getState().reviewOpen).toBe(false);
});

it.each([
  ['the folder', { projectPath: '/repos/docs' }, '/repos/docs'],
  ['the worktree', { projectPath: '/repos/docs', worktreePath: '/wt/docs' }, '/wt/docs'],
])('reads and commits in %s chosen for an unsent session', async (_place, chosen, folder) => {
  identity.current = { projectId: 'proj-1', noProject: false, ...chosen };
  git.getBranchDiffs.mockResolvedValue({ branch: 'feat/x', baseBranch: null, mergeBase: null, files: [] });
  git.gitCommit.mockResolvedValue({ commit: 'abc' });
  await openReview();
  for (const read of [git.getGitStatus, git.getWorkingStat, git.getGitBranch]) {
    expect(read).toHaveBeenCalledExactlyOnceWith(31415, 'proj-1', { folder });
  }
  expect(git.getWorkingDiff).toHaveBeenCalledExactlyOnceWith(31415, 'proj-1', 'src/a.ts', { folder });

  await userEvent.type(byId('commit-input'), 'docs: x');
  await click('commit-submit');
  expect(git.gitCommit).toHaveBeenCalledExactlyOnceWith(31415, 'proj-1', 'docs: x', { folder });

  chooseScope('branch');
  await waitFor(() => expect(git.getBranchDiffs).toHaveBeenCalledExactlyOnceWith(31415, 'proj-1', { folder }));
});

it.each([
  ['', 'fix: '],
  ['keep the page', 'fix: keep the page'],
  ['feat: keep the page', 'fix: keep the page'],
  ['feat(login)!: keep the page', 'fix(login)!: keep the page'],
  ['note: keep the page', 'fix: note: keep the page'],
])('the fix button turns the message "%s" into "%s"', async (before, after) => {
  await openReview();
  fireEvent.change(byId('commit-input'), { target: { value: before } });
  await click('commit-suggestion-fix');
  expect(byId('commit-input')).toHaveValue(after);
});

it('says it is loading, then that it failed, without counts, and loads again on Retry', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  let fail!: (error: Error) => void;
  git.getGitStatus.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
  render(<ReviewPanel />);
  setOpen(true);
  const unknown = () => {
    missing('review-file-tree-empty');
    missing('review-file-counts');
    expect(byId('commit-submit')).toHaveTextContent(/^Commit$/);
  };
  expect(screen.getByRole('status')).toHaveTextContent('Loading changes…');
  unknown();
  await act(async () => fail(new Error('offline')));
  expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t load the changes.');
  unknown();
  await click('load-retry');
  await waitFor(() => expect(rows()).toHaveLength(2));
  expect(screen.queryByRole('alert')).toBeNull();
});

it.each([
  ['close', []],
  ['commit-cancel', []],
  ['open-in-workspace', [{ type: 'open-file', path: 'src/a.ts' }]],
])('closes from %s, its header holding the only close button', async (button, intents) => {
  const emitted: object[] = [];
  const stop = onSurfaceIntent((intent) => emitted.push(intent));
  await openReview();
  expect(screen.getAllByRole('button', { name: /close/i })).toEqual([byId('close')]);
  await click(button);
  expect(useOverlaysStore.getState().reviewOpen).toBe(false);
  expect(emitted).toEqual(intents);
  stop();
});

it('says when a diff could not be loaded', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  git.getWorkingDiff.mockRejectedValue(new Error('network error'));
  render(<ReviewPanel />);
  setOpen(true);
  expect(await screen.findByText(/failed to load diff/i)).toBeInTheDocument();
});

it('asks git for nothing in a chat without a project (#346)', async () => {
  identity.current = { projectId: undefined, chatId: 'chat-1', noProject: true };
  render(<ReviewPanel />);
  setOpen(true);
  expect(screen.getByText('No changes to review')).toBeInTheDocument();
  for (const read of [...Object.values(git), ...Object.values(files)]) expect(read).not.toHaveBeenCalled();
});
