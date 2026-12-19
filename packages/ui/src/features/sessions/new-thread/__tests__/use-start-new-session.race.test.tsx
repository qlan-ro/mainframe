/** Global New session opens an unpicked draft (Choose a project), supersedes pending project drafts, and leaves scoped project starts to useStartProjectSession. */
import type { ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdapterInfo } from '@qlan-ro/mainframe-types';
import { getEffectiveModel } from '@/lib/api/adapters';
import { getProviderSettings } from '@/lib/api/settings';
import { seedAdapters } from '@/store/adapters';
import { useSessionFilters } from '@/store/session-filters';
import { DaemonPortProvider } from '../../runtime/daemon-port-context';
import { getDraftConfig, setDraftConfig } from '../../runtime/draft-config';
import { useNewThreadReady } from '../../runtime/new-thread-ready-store';
import { isDraftDiscarded } from '../discarded-drafts';
import { resetNewThreadDraft } from '../reset-new-thread-draft';
import { useDraftReturnTarget } from '../use-draft-return-target';
import { useOpenNewThreadDraft } from '../use-open-new-thread-draft';
import { useStartNewSession, useStartProjectSession } from '../use-start-new-session';

const aui = vi.hoisted(() => ({ threads: {} as object }));
vi.mock('@assistant-ui/react', () => ({ useAui: () => aui }));
vi.mock('@/lib/api/adapters', () => ({ getEffectiveModel: vi.fn() }));
vi.mock('@/lib/api/settings', () => ({ getProviderSettings: vi.fn() }));

const DRAFT = '__LOCALID_1';
const SOURCE = 'chat-7';
const setText = vi.fn();

/** `empty`: no draft slot yet, and after a switch it stays unobservable until a later macrotask. */
function fakeThreads(slot: 'boot' | 'empty') {
  let mainThreadId = SOURCE;
  let newThreadId = slot === 'boot' ? DRAFT : null;
  const threads = {
    getState: () => ({ mainThreadId, newThreadId }),
    switchToThread: (id: string) => void (mainThreadId = id),
    switchToNewThread: async () => {
      mainThreadId = DRAFT;
      if (slot === 'empty') setTimeout(() => (newThreadId = DRAFT), 0);
    },
    thread: () => ({ composer: () => ({ setText }) }),
  };
  aui.threads = threads;
  return threads;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  return { promise: new Promise<T>((done) => (resolve = done)), resolve: (value: T) => resolve(value) };
}

const wrapper = ({ children }: { children: ReactNode }) => (
  <DaemonPortProvider port={31415}>{children}</DaemonPortProvider>
);
function mount() {
  const { result } = renderHook(
    () => ({
      start: useStartNewSession(),
      startProject: useStartProjectSession(),
      open: useOpenNewThreadDraft(),
    }),
    { wrapper },
  );
  return {
    start: () => act(() => result.current.start()),
    startProject: (projectId: string) => act(() => result.current.startProject(projectId)),
    open: result.current.open,
  };
}
const isReady = () => useNewThreadReady.getState().isReady(DRAFT);

beforeEach(() => {
  vi.mocked(getProviderSettings).mockReset().mockResolvedValue({});
  vi.mocked(getEffectiveModel).mockReset().mockResolvedValue(null);
  setText.mockReset();
  seedAdapters([
    {
      id: 'claude',
      name: 'Claude',
      installed: true,
      models: [{ id: 'sonnet', label: 'Sonnet' }],
    } as unknown as AdapterInfo,
  ]);
  resetNewThreadDraft(DRAFT);
  useSessionFilters.setState({ filterProjectIds: new Set(['proj-source']) });
  useDraftReturnTarget.setState({ returnThreadId: null });
});

describe.each(['boot', 'empty'] as const)('from a %s draft slot', (slot) => {
  it('opens an unpicked draft without initializing or changing the sidebar filter, and dedupes repeat triggers', async () => {
    const threads = fakeThreads(slot);
    const { start } = mount();

    start();
    start();
    await waitFor(() => expect(threads.getState().newThreadId).toBe(DRAFT));
    await waitFor(() => expect(isDraftDiscarded(DRAFT)).toBe(true));
    start();

    expect(threads.getState().mainThreadId).toBe(DRAFT);
    expect(getDraftConfig(DRAFT)).toBeUndefined();
    expect(isReady()).toBe(false);
    expect(getProviderSettings).not.toHaveBeenCalled();
    expect(getEffectiveModel).not.toHaveBeenCalled();
    expect(useSessionFilters.getState().filterProjectIds).toEqual(new Set(['proj-source']));
    expect(useDraftReturnTarget.getState().returnThreadId).toBe(SOURCE);
  });

  it('reopens the unpicked draft after leaving it for an existing chat', async () => {
    const threads = fakeThreads(slot);
    const { start } = mount();

    start();
    await waitFor(() => expect(threads.getState().newThreadId).toBe(DRAFT));
    threads.switchToThread(SOURCE);
    start();

    expect(threads.getState().mainThreadId).toBe(DRAFT);
    expect(getDraftConfig(DRAFT)).toBeUndefined();
    expect(getProviderSettings).not.toHaveBeenCalled();
  });
});

it.each([
  ['a project draft', 'proj-source'],
  ['a No project draft', null],
])('resets %s back to unpicked and keeps its return target', async (_kind, existingProjectId) => {
  const threads = fakeThreads('boot');
  threads.switchToThread(DRAFT);
  useDraftReturnTarget.setState({ returnThreadId: SOURCE });
  setDraftConfig(DRAFT, { projectId: existingProjectId, adapterId: 'claude' });
  useNewThreadReady.getState().markReady(DRAFT);
  const { start } = mount();

  start();
  await waitFor(() => expect(isDraftDiscarded(DRAFT)).toBe(true));

  expect(getDraftConfig(DRAFT)).toBeUndefined();
  expect(isReady()).toBe(false);
  expect(getProviderSettings).not.toHaveBeenCalled();
  expect(useDraftReturnTarget.getState().returnThreadId).toBe(SOURCE);
  expect(useSessionFilters.getState().filterProjectIds).toEqual(new Set(['proj-source']));
});

it('supersedes a project switch before its draft is observable', async () => {
  const threads = fakeThreads('empty');
  const { start, open } = mount();
  const project = open({ projectId: 'proj-source', prefill: 'Project prompt' });
  expect(threads.getState().newThreadId).toBeNull();
  start();
  start();
  await project;
  await waitFor(() => expect(isDraftDiscarded(DRAFT)).toBe(true));
  expect(getDraftConfig(DRAFT)).toBeUndefined();
  expect(isReady()).toBe(false);
  expect(getProviderSettings).not.toHaveBeenCalled();
  expect(setText).not.toHaveBeenCalled();
  expect(useDraftReturnTarget.getState().returnThreadId).toBe(SOURCE);
});

it('replaces a project draft still loading, which then changes neither the draft nor its text', async () => {
  fakeThreads('boot');
  const model = deferred<string>();
  vi.mocked(getEffectiveModel).mockReturnValueOnce(model.promise);
  const { start, open } = mount();
  const project = open({ projectId: 'proj-source', prefill: 'Project prompt' });
  await waitFor(() => expect(getEffectiveModel).toHaveBeenCalledTimes(1));
  start();
  await waitFor(() => expect(isDraftDiscarded(DRAFT)).toBe(true));
  model.resolve('sonnet');
  await project;
  expect(getDraftConfig(DRAFT)).toBeUndefined();
  expect(isReady()).toBe(false);
  expect(setText).not.toHaveBeenCalled();
});

it('useStartProjectSession explicitly scopes a draft to the chosen project and dedupes repeat triggers', async () => {
  fakeThreads('boot');
  const settings = deferred<Awaited<ReturnType<typeof getProviderSettings>>>();
  vi.mocked(getProviderSettings).mockReturnValue(settings.promise);
  const { startProject } = mount();

  startProject('proj-source');
  await waitFor(() => expect(getProviderSettings).toHaveBeenCalledTimes(1));
  startProject('proj-source');
  settings.resolve({ claude: { defaultMode: 'acceptEdits' } });
  await waitFor(() => expect(isReady()).toBe(true));

  expect(getDraftConfig(DRAFT)).toMatchObject({ projectId: 'proj-source', permissionMode: 'acceptEdits' });
  expect(getProviderSettings).toHaveBeenCalledTimes(1);
  expect(useDraftReturnTarget.getState().returnThreadId).toBe(SOURCE);
});
