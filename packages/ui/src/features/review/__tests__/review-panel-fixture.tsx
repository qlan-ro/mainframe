/** The real panel over a faked git API and session identity. */
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, vi } from 'vitest';
import { useOverlaysStore } from '@/store/overlays';
import { useReviewWork } from '../review-work';

const fakes = vi.hoisted(() => ({
  git: {
    getGitWorkingTree: vi.fn(),
    getWorkingStat: vi.fn(),
    getGitBranch: vi.fn(),
    getBranchDiffs: vi.fn(),
    getWorkingDiff: vi.fn(),
    gitCommit: vi.fn(),
    gitWriteCommitMessage: vi.fn(),
    gitPush: vi.fn(),
    listGitHubRemotes: vi.fn(),
    gitContinueRebase: vi.fn(),
  },
  files: { getSessionFiles: vi.fn(), getSessionDiff: vi.fn() },
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
  session: { thread: 'chat-1', identity: {} as object },
}));
export const { git, files, session, toast } = fakes;

vi.mock('@/lib/toast', () => ({ mfToast: fakes.toast }));
vi.mock('@/lib/api/git', () => fakes.git);
vi.mock('@/lib/api/files', async (orig) => ({ ...(await orig<object>()), ...fakes.files }));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({
  useDaemonPort: () => 31415,
  useKnownDaemonPort: () => 31415,
}));
vi.mock('@/features/sessions/use-active-identity', () => ({ useActiveIdentity: () => fakes.session.identity }));
vi.mock('@/features/chat/runtime/use-active-thread-id', () => ({ useActiveThreadId: () => fakes.session.thread }));
vi.mock('@assistant-ui/react', async (orig) => ({ ...(await orig<object>()), useAuiState: () => undefined }));
vi.mock('@/features/editor/CmDiffEditor', () => ({
  CmDiffEditor: (props: { original: string; modified: string }) => (
    <div data-testid="diff">
      {props.original} → {props.modified}
    </div>
  ),
}));

const { ReviewPanel } = await import('../ReviewPanel');

export const byId = (id: string) => screen.getByTestId(`review-${id}`);
export const missing = (id: string | RegExp) => expect(screen.queryByTestId(id)).toBeNull();
export const click = (id: string) => userEvent.click(byId(id));
export const isOpen = () => useOverlaysStore.getState().reviewOpen;
export const setOpen = (open: boolean) => act(() => useOverlaysStore.getState().setReviewOpen(open));
// Radix tabs activate on mouse-down, not on click.
export const chooseScope = (scope: string) => fireEvent.mouseDown(byId(`scope-${scope}`));
export const refocus = () => act(async () => window.dispatchEvent(new Event('focus')));
export const rows = () => screen.getAllByTestId(/^review-file-row-/).map((row) => row.textContent);
export const panel = () => <ReviewPanel />;
export const renderPanel = () => render(panel());

export async function openReview() {
  const view = renderPanel();
  setOpen(true);
  await screen.findByTestId('diff');
  return view;
}

beforeEach(() => {
  vi.clearAllMocks();
  setOpen(false);
  useReviewWork.setState({}, true);
  session.thread = 'chat-1';
  session.identity = { projectId: 'proj-1', chatId: 'chat-1', noProject: false };
  const changed = [
    { path: 'src/a.ts', status: 'M', version: 'a-1' },
    { path: 'README.md', status: '??', version: 'readme-1' },
  ];
  git.getGitWorkingTree.mockResolvedValue({ files: changed, treeState: 'tree-1' });
  const stat = { path: 'src/a.ts', additions: 18, deletions: 7 };
  git.getWorkingStat.mockResolvedValue({ files: [stat], totalAdditions: 18, totalDeletions: 7 });
  git.gitWriteCommitMessage.mockResolvedValue(null);
  git.getGitBranch.mockResolvedValue({ branch: 'feat/x' });
  git.getWorkingDiff.mockResolvedValue({ original: 'old', modified: 'new', diff: '', source: 'git' });
});
