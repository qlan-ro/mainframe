import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/api/todos-github', () => ({
  getLink: vi.fn(),
  listPairs: vi.fn(),
  listIssues: vi.fn(),
  getReport: vi.fn(),
}));

const mockTodosLoad = vi.fn();
vi.mock('../../use-todos-store', () => ({
  useTodosStore: { getState: () => ({ load: mockTodosLoad }) },
}));

import { useGitHubSyncStore } from '../use-github-sync-store';
import { ApiRequestError } from '@/lib/api/http';
import * as githubApi from '@/lib/api/todos-github';
import type { Link, Pair, RemoteIssue, WorkflowLabelSet } from '@/lib/api/todos-github';

const PORT = 31415;
const PROJECT_ID = 'proj-abc';
const LINK: Link = {
  projectId: PROJECT_ID,
  owner: 'qlan-ro',
  repo: 'mainframe',
  remoteName: 'origin',
  credentialLabel: 'github',
  lastSyncedAt: null,
};
const LABELS: WorkflowLabelSet = { prefixes: ['route:'], labels: ['ready-for-agent'] };
const PAIR_A: Pair = {
  todoId: 'todo-a',
  todoNumber: 285,
  issueNumber: 219,
  issueUrl: 'https://github.com/qlan-ro/mainframe/issues/219',
  pairState: 'clean',
  stateReason: null,
};
const ISSUE: RemoteIssue = { number: 42, title: 'Fix the login bug', labels: ['bug'], pairedTodoNumber: null };
const AUTH_MESSAGE = 'GitHub rejected the stored credential — the token is missing, expired, or revoked.';

type LinkStatus = Awaited<ReturnType<typeof githubApi.getLink>>;
const status = (link: Link | null, running = false): LinkStatus => ({
  link,
  running,
  latestRunId: null,
  workflowLabels: LABELS,
});
const store = () => useGitHubSyncStore.getState();

beforeEach(() => {
  useGitHubSyncStore.setState({
    link: null,
    workflowLabels: { prefixes: [], labels: [] },
    pairs: {},
    running: false,
    issues: [],
    loading: false,
    error: null,
    errorAuth: false,
    dialog: null,
  });
  vi.clearAllMocks();
  vi.mocked(githubApi.listPairs).mockResolvedValue([]);
  store().init(PORT, PROJECT_ID);
});

describe('useGitHubSyncStore.load', () => {
  it('fetches link and pairs for the initialized project and keys pairs by todo', async () => {
    vi.mocked(githubApi.getLink).mockResolvedValue(status(LINK, true));
    vi.mocked(githubApi.listPairs).mockResolvedValue([PAIR_A]);
    await store().load();

    expect(githubApi.getLink).toHaveBeenCalledWith(PORT, PROJECT_ID);
    expect(githubApi.listPairs).toHaveBeenCalledWith(PORT, PROJECT_ID);
    expect(store()).toMatchObject({
      link: LINK,
      running: true,
      pairs: { 'todo-a': PAIR_A },
      workflowLabels: LABELS,
      loading: false,
      error: null,
    });
  });

  it('records a failure and leaves the link alone', async () => {
    vi.mocked(githubApi.getLink).mockRejectedValue(new Error('daemon unreachable'));
    await store().load();
    expect(store()).toMatchObject({ loading: false, error: 'daemon unreachable', link: null });
  });

  it('drops an earlier, slower load once a newer load has started', async () => {
    let resolveSlow!: (v: LinkStatus) => void;
    vi.mocked(githubApi.getLink)
      .mockImplementationOnce(() => new Promise((res) => (resolveSlow = res)))
      .mockResolvedValueOnce(status(LINK));
    const first = store().load();
    await store().load();
    resolveSlow(status({ ...LINK, owner: 'stale-owner' }, true));
    await first;

    expect(store().link).toEqual(LINK);
  });
});

describe('useGitHubSyncStore.loadIssues', () => {
  it('sets issues without refetching the todos store', async () => {
    vi.mocked(githubApi.listIssues).mockResolvedValue([ISSUE]);
    await store().loadIssues();

    expect(githubApi.listIssues).toHaveBeenCalledWith(PORT, PROJECT_ID);
    expect(store().issues).toEqual([ISSUE]);
    expect(mockTodosLoad).not.toHaveBeenCalled();
  });

  it.each([
    [
      'a 503 becomes the credential repair message',
      503,
      'GitHub API 401: {"message":"Bad credentials"}',
      AUTH_MESSAGE,
      true,
    ],
    ['any other status keeps its own message', 500, 'internal server error', 'internal server error', false],
  ])('%s', async (_name, code, raw, message, auth) => {
    vi.mocked(githubApi.listIssues).mockRejectedValue(new ApiRequestError(raw, [], code));
    await store().loadIssues();
    expect(store()).toMatchObject({ error: message, errorAuth: auth });
  });

  it.each([
    ['a retried issue fetch', () => store().loadIssues()],
    ['a sync state reload', () => store().load()],
  ])('clears a stale auth failure on %s', async (_name, retry) => {
    vi.mocked(githubApi.listIssues).mockRejectedValueOnce(new ApiRequestError('GitHub API 401', [], 503));
    vi.mocked(githubApi.listIssues).mockResolvedValueOnce([]);
    vi.mocked(githubApi.getLink).mockResolvedValue(status(null));
    await store().loadIssues();
    expect(store().errorAuth).toBe(true);

    await retry();
    expect(store()).toMatchObject({ error: null, errorAuth: false });
  });
});

describe('useGitHubSyncStore.openDialog', () => {
  it('fetches nothing for the token dialog', () => {
    store().openDialog({ kind: 'token' });
    expect(store().dialog).toEqual({ kind: 'token' });
    expect(githubApi.listIssues).not.toHaveBeenCalled();
    expect(githubApi.getReport).not.toHaveBeenCalled();
  });
});
