// The token row is the real GitHubTokenField on the real automations store with a fake gateway.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const PORT = 31415;
const PROJECT_ID = 'proj-abc';

const listGitHubRemotes = vi.fn();
vi.mock('@/lib/api/git', () => ({ listGitHubRemotes: (...args: unknown[]) => listGitHubRemotes(...args) }));

const linkRepo = vi.fn();
const closeDialog = vi.fn();
vi.mock('../use-github-sync-store', () => ({
  useGitHubSyncStore: () => ({ port: PORT, projectId: PROJECT_ID, linkRepo, closeDialog }),
}));

import { useAutomationsStore } from '@/features/automations/data/use-automations-store';
import { createFakeGateway as fakeGateway } from '@/features/automations/data/__tests__/fake-gateway';

const { LinkRepoDialog } = await import('../LinkRepoDialog');

const REMOTES = [
  { name: 'origin', owner: 'qlan-ro', repo: 'mainframe' },
  { name: 'upstream', owner: 'qlan-ro', repo: 'mainframe-fork' },
];

/** Seeds the daemon's stored credential labels the dialog reads connectedness from. */
const withStoredLabels = (labels: string[]): void => {
  useAutomationsStore.setState({ credentials: [], gateway: fakeGateway({ listCredentialLabels: async () => labels }) });
};

beforeEach(() => {
  vi.clearAllMocks();
  listGitHubRemotes.mockResolvedValue(REMOTES);
  withStoredLabels([]);
});

const confirm = () => screen.getByTestId('tasks-github-link-confirm');

describe('LinkRepoDialog', () => {
  it('lists the project remotes, and enables confirm once a remote is picked and a pasted token is saved', async () => {
    const putCredential = vi.fn(async () => {});
    useAutomationsStore.setState({
      credentials: [],
      gateway: fakeGateway({ listCredentialLabels: async () => [], putCredential }),
    });
    render(<LinkRepoDialog />);

    const originRadio = await screen.findByTestId('tasks-github-remote-origin');
    const upstreamRadio = screen.getByTestId('tasks-github-remote-upstream');
    expect(listGitHubRemotes).toHaveBeenCalledWith(PORT, PROJECT_ID);
    expect(screen.queryAllByRole('radio')).toHaveLength(2);
    for (const part of ['qlan-ro/mainframe', 'origin'])
      expect(originRadio.closest('label,div')?.textContent).toContain(part);
    for (const part of ['qlan-ro/mainframe-fork', 'upstream'])
      expect(upstreamRadio.closest('label,div')?.textContent).toContain(part);
    expect(screen.queryByTestId('tasks-github-credential-connected')).toBeNull();

    await userEvent.click(originRadio);
    expect(confirm()).toHaveAttribute('aria-disabled', 'true');

    await userEvent.type(screen.getByTestId('tasks-github-credential-input'), 'ghp_live_abc');
    await userEvent.click(screen.getByTestId('tasks-github-credential-save'));
    expect(putCredential).toHaveBeenCalledWith('github', 'ghp_live_abc');
    expect((await screen.findByTestId('tasks-github-credential-connected')).textContent).toContain('connected');
    await waitFor(() => expect(confirm()).toBeEnabled());
  });

  it('with a stored token shows it connected, and links the picked remote', async () => {
    withStoredLabels(['github']);
    render(<LinkRepoDialog />);
    expect((await screen.findByTestId('tasks-github-credential-connected')).textContent).toContain('connected');
    expect(screen.queryByTestId('tasks-github-credential-input')).toBeNull();
    expect(confirm()).toHaveAttribute('aria-disabled', 'true');

    await userEvent.click(await screen.findByTestId('tasks-github-remote-origin'));
    expect(confirm()).toBeEnabled();
    await userEvent.click(confirm());
    expect(linkRepo).toHaveBeenCalledWith({
      projectId: PROJECT_ID,
      owner: 'qlan-ro',
      repo: 'mainframe',
      remoteName: 'origin',
      credentialLabel: 'github',
    });
  });

  it('Replace… reveals the token field again, and cancel closes', async () => {
    withStoredLabels(['github']);
    render(<LinkRepoDialog />);
    await userEvent.click(await screen.findByTestId('tasks-github-credential-replace'));
    expect(screen.getByTestId('tasks-github-credential-input')).toBeTruthy();
    expect(screen.queryByTestId('tasks-github-credential-connected')).toBeNull();

    await userEvent.click(screen.getByTestId('tasks-github-link-cancel'));
    expect(closeDialog).toHaveBeenCalledOnce();
  });

  it('says it is loading, then that it failed, and lists the repositories after Retry', async () => {
    let fail!: (error: Error) => void;
    listGitHubRemotes.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
    render(<LinkRepoDialog />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading repositories…');
    expect(screen.queryByText(/No GitHub remotes/)).toBeNull();
    fail(new Error('offline'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t load the repositories · offline');
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByTestId('tasks-github-remote-origin')).toBeInTheDocument();
  });

  it('says what the Link button still needs', async () => {
    render(<LinkRepoDialog />);
    const missing = () => screen.queryByTestId('tasks-github-link-missing')?.textContent;
    const origin = await screen.findByTestId('tasks-github-remote-origin');
    expect(missing()).toBe('Choose a repository and save a GitHub token first.');
    await userEvent.click(origin);
    expect(missing()).toBe('Save a GitHub token first.');
    await userEvent.type(screen.getByTestId('tasks-github-credential-input'), 'ghp_live_abc');
    await userEvent.click(screen.getByTestId('tasks-github-credential-save'));
    await waitFor(() => expect(confirm()).toBeEnabled());
    expect(missing()).toBeUndefined();
  });
});
