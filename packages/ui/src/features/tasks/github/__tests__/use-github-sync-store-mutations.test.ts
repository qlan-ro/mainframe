import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/api/todos-github', () => ({
  getLink: vi.fn(),
  linkRepo: vi.fn(),
  unlinkRepo: vi.fn(),
  listPairs: vi.fn(),
  deletePair: vi.fn(),
  importIssues: vi.fn(),
  publishTask: vi.fn(),
  runSync: vi.fn(),
}));

const mockTodosLoad = vi.fn();
vi.mock('../../use-todos-store', () => ({
  useTodosStore: { getState: () => ({ load: mockTodosLoad }) },
}));

import { useGitHubSyncStore } from '../use-github-sync-store';
import * as githubApi from '@/lib/api/todos-github';
import type { Link, RunSummary } from '@/lib/api/todos-github';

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
const LINK_INPUT = {
  projectId: PROJECT_ID,
  owner: 'qlan-ro',
  repo: 'mainframe',
  remoteName: 'origin',
  credentialLabel: 'github',
};
const RUN: RunSummary = {
  runId: 'run-1',
  finishedAt: '2026-07-31T14:22:00.000Z',
  pairsReconciled: 5,
  overwrites: 4,
  failure: null,
  reached: 5,
  total: 5,
};
const TASKS = [[PORT, PROJECT_ID]];
const store = () => useGitHubSyncStore.getState();

beforeEach(() => {
  useGitHubSyncStore.setState({ link: null, running: false, lastRun: null });
  vi.clearAllMocks();
  vi.mocked(githubApi.getLink).mockResolvedValue({
    link: LINK,
    running: false,
    latestRunId: null,
    workflowLabels: { prefixes: [], labels: [] },
  });
  vi.mocked(githubApi.listPairs).mockResolvedValue([]);
  store().init(PORT, PROJECT_ID);
});

describe('useGitHubSyncStore mutations', () => {
  it.each([
    ['linkRepo', () => store().linkRepo(LINK_INPUT), githubApi.linkRepo, [PORT, LINK_INPUT], []],
    ['unlinkRepo', () => store().unlinkRepo(), githubApi.unlinkRepo, [PORT, PROJECT_ID], []],
    ['importIssues', () => store().importIssues([42]), githubApi.importIssues, [PORT, PROJECT_ID, [42]], TASKS],
    ['publish', () => store().publish('todo-a'), githubApi.publishTask, [PORT, PROJECT_ID, 'todo-a'], TASKS],
    ['unlinkPair', () => store().unlinkPair('todo-a'), githubApi.deletePair, [PORT, 'todo-a'], TASKS],
  ] as const)('%s calls the API and reloads its own state', async (_name, run, api, args, todoLoads) => {
    await run();

    expect(api).toHaveBeenCalledWith(...args);
    expect(githubApi.getLink).toHaveBeenCalledOnce();
    expect(githubApi.listPairs).toHaveBeenCalledOnce();
    expect(store().link).toEqual(LINK);
    expect(mockTodosLoad.mock.calls).toEqual(todoLoads);
  });
});

describe('useGitHubSyncStore.sync', () => {
  it('is running during the call, then records lastRun and refetches both stores', async () => {
    let resolveSync!: (v: RunSummary) => void;
    vi.mocked(githubApi.runSync).mockImplementation(() => new Promise((res) => (resolveSync = res)));
    const pending = store().sync();
    expect(store().running).toBe(true);

    resolveSync(RUN);
    await pending;

    expect(githubApi.runSync).toHaveBeenCalledWith(PORT, PROJECT_ID);
    expect(store()).toMatchObject({ running: false, lastRun: RUN });
    expect(githubApi.getLink).toHaveBeenCalledOnce();
    expect(mockTodosLoad).toHaveBeenCalledWith(PORT, PROJECT_ID);
  });

  it('refuses a second sync while one is already running', async () => {
    useGitHubSyncStore.setState({ running: true });
    await store().sync();
    expect(githubApi.runSync).not.toHaveBeenCalled();
  });
});

it('refreshes the synced project after switching the filter and keeps its report off the other project', async () => {
  vi.mocked(githubApi.runSync).mockResolvedValueOnce(RUN);
  const pending = store().sync();
  store().init(PORT, 'other');
  await pending;
  expect(mockTodosLoad.mock.calls).toEqual(TASKS);
  expect(store().lastRun).toBeNull();
});
