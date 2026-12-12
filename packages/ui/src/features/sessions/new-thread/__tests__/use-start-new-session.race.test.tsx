/** Overlapping New Session triggers settle on one No project draft; only assistant-ui's threads and the daemon API are fakes. */
import type { ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdapterInfo } from '@qlan-ro/mainframe-types';
import { getEffectiveModel } from '@/lib/api/adapters';
import { getProviderSettings } from '@/lib/api/settings';
import { seedAdapters } from '@/store/adapters';
import { useSessionFilters } from '@/store/session-filters';
import { DaemonPortProvider } from '../../runtime/daemon-port-context';
import { getDraftConfig } from '../../runtime/draft-config';
import { useNewThreadReady } from '../../runtime/new-thread-ready-store';
import { resetNewThreadDraft } from '../reset-new-thread-draft';
import { useDraftReturnTarget } from '../use-draft-return-target';
import { useOpenNewThreadDraft } from '../use-open-new-thread-draft';
import { useStartNewSession } from '../use-start-new-session';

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
  const { result } = renderHook(() => ({ start: useStartNewSession(), open: useOpenNewThreadDraft() }), { wrapper });
  return { start: () => act(() => result.current.start()), open: result.current.open };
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
  it('repeated triggers settle on one No project draft, in the scope and with the way back it had', async () => {
    fakeThreads(slot);
    const settings = deferred<Awaited<ReturnType<typeof getProviderSettings>>>();
    const model = deferred<string>();
    vi.mocked(getProviderSettings).mockReturnValue(settings.promise);
    vi.mocked(getEffectiveModel).mockReturnValue(model.promise);
    const { start } = mount();

    start();
    await waitFor(() => expect(getProviderSettings).toHaveBeenCalled());
    start();
    settings.resolve({ claude: { defaultMode: 'acceptEdits' } });
    await waitFor(() => expect(getEffectiveModel).toHaveBeenCalled());
    start();
    expect(getDraftConfig(DRAFT)).toBeUndefined();
    model.resolve('claude-fable-5-1');
    await waitFor(() => expect(isReady()).toBe(true));

    expect(getDraftConfig(DRAFT)).toMatchObject({
      projectId: null,
      permissionMode: 'acceptEdits',
      model: 'default',
      cliModel: 'claude-fable-5-1',
    });
    expect(getProviderSettings).toHaveBeenCalledTimes(1);
    expect(getEffectiveModel).toHaveBeenCalledExactlyOnceWith(31415, 'claude', undefined);
    expect(useSessionFilters.getState().filterProjectIds).toEqual(new Set(['proj-source']));
    expect(useDraftReturnTarget.getState().returnThreadId).toBe(SOURCE);
  });

  it('opens a draft again after it was left during the model lookup', async () => {
    const threads = fakeThreads(slot);
    const model = deferred<string>();
    vi.mocked(getEffectiveModel).mockReturnValueOnce(model.promise);
    const { start } = mount();
    start();
    await waitFor(() => expect(getEffectiveModel).toHaveBeenCalledTimes(1));
    threads.switchToThread(SOURCE);
    start();
    expect(threads.getState().mainThreadId).toBe(DRAFT);
    await waitFor(() => expect(isReady()).toBe(true));
    model.resolve('sonnet');
  });
});

it('supersedes a project switch before its draft is observable', async () => {
  const threads = fakeThreads('empty');
  const { start, open } = mount();
  const project = open({ projectId: 'proj-source', prefill: 'Project prompt' });
  expect(threads.getState().newThreadId).toBeNull();
  start();
  start();
  await project;
  await waitFor(() => expect(getDraftConfig(DRAFT)?.projectId).toBeNull());
  expect(getProviderSettings).toHaveBeenCalledTimes(1);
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
  await waitFor(() => expect(getDraftConfig(DRAFT)?.projectId).toBeNull());
  model.resolve('sonnet');
  await project;
  expect(getDraftConfig(DRAFT)?.projectId).toBeNull();
  expect(setText).not.toHaveBeenCalled();
});
