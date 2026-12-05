/**
 * Exercises double New triggers through the real draft initialization and stores.
 * Daemon settings/model reads and the assistant-ui threads scope are controlled.
 */
import { draftRowVisible } from '../draft-row';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import type { AdapterInfo } from '@qlan-ro/mainframe-types';

const DRAFT_ID = '__LOCALID_1';
const SOURCE_THREAD_ID = 'chat-7';
const SOURCE_PROJECT_ID = 'proj-source';

interface ThreadsDouble {
  selectExistingThread: () => void;
  getState: () => { mainThreadId: string | null; newThreadId: string | null };
  switchToNewThread: () => void | Promise<void>;
}

function createThreadsDouble(kind: 'boot' | 'empty'): ThreadsDouble {
  let mainThreadId: string | null = SOURCE_THREAD_ID;
  let settled = kind === 'boot';

  return {
    selectExistingThread: () => {
      mainThreadId = SOURCE_THREAD_ID;
    },
    getState: () => ({ mainThreadId, newThreadId: settled ? DRAFT_ID : kind === 'boot' ? DRAFT_ID : null }),
    switchToNewThread: () => {
      mainThreadId = DRAFT_ID;
      if (kind === 'boot') {
        settled = true;
        return;
      }
      // Empty slot: switchToNewThread's own await resolves fast, but the slot
      // stays unobservable (newThreadId null) until a later macrotask.
      return Promise.resolve().then(() => {
        setTimeout(() => {
          settled = true;
        }, 0);
      });
    },
  };
}

let currentDouble: ThreadsDouble = createThreadsDouble('boot');
let filterProjectIds: Set<string> = new Set();

vi.mock('@assistant-ui/react', () => ({
  useAui: () => ({ threads: currentDouble }),
}));

vi.mock('@/store/session-filters', () => ({
  useSessionFilters: { getState: () => ({ filterProjectIds }) },
  soleProjectId: (ids: ReadonlySet<string>) => (ids.size === 1 ? [...ids][0]! : null),
}));

const abandonCreateForLocal = vi.fn();
vi.mock('../../runtime/new-thread-coordinator', () => ({
  abandonCreateForLocal: (...args: unknown[]) => abandonCreateForLocal(...args),
  isCreatePending: () => false,
}));

const getEffectiveModel = vi.fn();
vi.mock('@/lib/api/adapters', () => ({ getEffectiveModel: (...args: unknown[]) => getEffectiveModel(...args) }));
const getProviderSettings = vi.fn();
vi.mock('@/lib/api/settings', () => ({ getProviderSettings: (...args: unknown[]) => getProviderSettings(...args) }));

const setText = vi.fn();
const mfToastError = vi.fn();
const clearProjectFilter = vi.fn();

vi.mock('../use-open-new-thread-draft', () => ({
  useOpenNewThreadDraft: () => (args: { projectId: string | null; adapterId?: string }) =>
    realOpenNewThreadDraft(args, {
      filterProjectIds,
      clearProjectFilter,
      runtimeThreads: currentDouble,
      setReturnTarget: (id: string | null) => realUseDraftReturnTarget.getState().setReturnTarget(id),
      resetNewThreadDraft: realResetNewThreadDraft,
      initializeDraft: ({
        localId,
        projectId,
        adapterId,
      }: {
        localId: string;
        projectId: string | null;
        adapterId?: string;
      }) =>
        realInitializeDraft({
          localId,
          projectId,
          port: 31415,
          defaultAdapterId: null,
          adapters: TEST_ADAPTERS,
          adapterId,
        }),
      setText,
      mfToastError,
    }),
}));

import { getDraftConfig, useDraftConfigStore } from '../../runtime/draft-config';
import { useNewThreadReady } from '../../runtime/new-thread-ready-store';
import { useDraftReturnTarget as realUseDraftReturnTarget } from '../use-draft-return-target';
import { resetNewThreadDraft as realResetNewThreadDraft } from '../reset-new-thread-draft';
import { initializeDraft as realInitializeDraft } from '../initialize-draft';
import { openNewThreadDraft as realOpenNewThreadDraft } from '../open-new-thread-draft';
import { useStartNewSession } from '../use-start-new-session';

const TEST_ADAPTERS: AdapterInfo[] = [
  {
    id: 'claude',
    name: 'Claude',
    description: 'Claude Code',
    installed: true,
    models: [{ id: 'sonnet', label: 'Sonnet', isDefault: true, supportedEfforts: ['low', 'medium'] }],
    capabilities: { planMode: true },
  },
];

/** Waits for the empty-slot double's newThreadId to become observable (the
 *  same macrotask gap #359's `waitForSwitchedDraft` bridges). `vi.waitFor`
 *  only stops retrying once the callback does NOT throw — a bare boolean
 *  return is not enough. */
async function waitForSlotSettled(): Promise<void> {
  await vi.waitFor(() => {
    if (currentDouble.getState().newThreadId == null) throw new Error('slot not settled yet');
  });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

beforeEach(() => {
  filterProjectIds = new Set();
  currentDouble = createThreadsDouble('boot');
  getProviderSettings.mockReset();
  getEffectiveModel.mockReset().mockResolvedValue(null);
  abandonCreateForLocal.mockReset();
  setText.mockReset();
  mfToastError.mockReset();
  clearProjectFilter.mockReset().mockImplementation(() => {
    filterProjectIds = new Set();
  });
  useDraftConfigStore.setState({ drafts: new Map() });
  useNewThreadReady.setState({ readyIds: new Set(), initializations: new Map() });
  realUseDraftReturnTarget.setState({ returnThreadId: null });
});

it('replaces a pending filtered boot draft with No project', async () => {
  filterProjectIds = new Set([SOURCE_PROJECT_ID]);
  currentDouble.switchToNewThread();
  const projectSettings = deferred<Record<string, unknown>>();
  getProviderSettings.mockResolvedValue({}).mockReturnValueOnce(projectSettings.promise);
  const oldDraft = realInitializeDraft({
    localId: DRAFT_ID,
    projectId: SOURCE_PROJECT_ID,
    port: 31415,
    defaultAdapterId: null,
    adapters: TEST_ADAPTERS,
  });
  const { result } = renderHook(() => useStartNewSession());

  act(() => result.current());
  try {
    await vi.waitFor(() => expect(getDraftConfig(DRAFT_ID)?.projectId).toBeNull());
  } finally {
    projectSettings.resolve({});
    await oldDraft;
  }

  expect(getDraftConfig(DRAFT_ID)?.projectId).toBeNull();
  expect(filterProjectIds).toEqual(new Set([SOURCE_PROJECT_ID]));
});

describe.each([
  ['a boot draft already occupying the slot', 'boot'],
  ['an empty slot right after a committed chat', 'empty'],
] as const)('double New-session trigger with a stalled provider-settings fetch — %s', (_label, kind) => {
  beforeEach(() => {
    currentDouble = createThreadsDouble(kind);
  });

  it('coalesces repeated New Session triggers', async () => {
    const request = deferred<Record<string, unknown>>();
    getProviderSettings.mockReturnValue(request.promise);

    const { result, rerender } = renderHook(() => useStartNewSession());

    act(() => result.current());
    if (kind === 'empty') await act(async () => waitForSlotSettled());
    rerender();
    await vi.waitFor(() =>
      expect(useNewThreadReady.getState().getInitialization(DRAFT_ID).status).toBe('initializing'),
    );

    // Second trigger, still before the fetch resolves.
    act(() => result.current());
    rerender();
    await vi.waitFor(() =>
      expect(useNewThreadReady.getState().getInitialization(DRAFT_ID).status).toBe('initializing'),
    );

    request.resolve({ claude: { defaultMode: 'acceptEdits' } });
    await act(async () => vi.waitFor(() => expect(useNewThreadReady.getState().isReady(DRAFT_ID)).toBe(true)));
    expect(getDraftConfig(DRAFT_ID)?.projectId).toBeNull();
    expect(useNewThreadReady.getState().isReady(DRAFT_ID)).toBe(true);
    expect(realUseDraftReturnTarget.getState().returnThreadId).toBe(SOURCE_THREAD_ID);
  });

  it('keeps the filtered sidebar scope and shows the No project draft', async () => {
    filterProjectIds = new Set(['proj-pill']);
    const request = deferred<Record<string, unknown>>();
    getProviderSettings.mockReturnValue(request.promise);

    const { result, rerender } = renderHook(() => useStartNewSession());

    act(() => result.current());
    if (kind === 'empty') await act(async () => waitForSlotSettled());
    rerender();
    act(() => result.current());
    rerender();

    request.resolve({ claude: { defaultMode: 'acceptEdits' } });
    await act(async () => vi.waitFor(() => expect(useNewThreadReady.getState().isReady(DRAFT_ID)).toBe(true)));

    const draft = getDraftConfig(DRAFT_ID);
    expect(draft?.projectId).toBeNull();
    expect(filterProjectIds).toEqual(new Set(['proj-pill']));
    expect(
      draftRowVisible(draft ? { newThreadId: DRAFT_ID, projectId: draft.projectId } : null, filterProjectIds),
    ).toBe(true);
    expect(getProviderSettings).toHaveBeenCalledOnce();
    expect(useNewThreadReady.getState().isReady(DRAFT_ID)).toBe(true);
  });

  it('keeps No project through a second trigger while model resolution is pending', async () => {
    const model = deferred<string>();
    getProviderSettings.mockResolvedValue({ claude: { defaultMode: 'acceptEdits' } });
    getEffectiveModel.mockReturnValue(model.promise);
    const { result, rerender } = renderHook(() => useStartNewSession());

    act(() => result.current());
    await act(async () => vi.waitFor(() => expect(getEffectiveModel).toHaveBeenCalledOnce()));
    expect(getEffectiveModel).toHaveBeenCalledWith(31415, 'claude', undefined);
    expect(getDraftConfig(DRAFT_ID)).toBeUndefined();
    await vi.waitFor(() =>
      expect(useNewThreadReady.getState().getInitialization(DRAFT_ID).status).toBe('initializing'),
    );
    rerender();
    act(() => result.current());
    await vi.waitFor(() =>
      expect(useNewThreadReady.getState().getInitialization(DRAFT_ID).status).toBe('initializing'),
    );
    expect(getProviderSettings).toHaveBeenCalledOnce();
    expect(getEffectiveModel).toHaveBeenCalledOnce();

    model.resolve('claude-fable-5-1');
    await act(async () => vi.waitFor(() => expect(useNewThreadReady.getState().isReady(DRAFT_ID)).toBe(true)));
    expect(getDraftConfig(DRAFT_ID)).toMatchObject({
      projectId: null,
      model: 'default',
      cliModel: 'claude-fable-5-1',
    });
    expect(realUseDraftReturnTarget.getState().returnThreadId).toBe(SOURCE_THREAD_ID);
  });

  it('opens a draft again after leaving it during model resolution', async () => {
    const model = deferred<string>();
    getProviderSettings.mockResolvedValue({});
    getEffectiveModel.mockReturnValueOnce(model.promise);
    const { result } = renderHook(() => useStartNewSession());

    try {
      act(() => result.current());
      await vi.waitFor(() => expect(getEffectiveModel).toHaveBeenCalledOnce());
      currentDouble.selectExistingThread();

      act(() => result.current());
      expect(currentDouble.getState().mainThreadId).toBe(DRAFT_ID);
      await vi.waitFor(() => expect(useNewThreadReady.getState().isReady(DRAFT_ID)).toBe(true));
    } finally {
      model.resolve('sonnet');
    }
  });

  it('opens No project when no project filter is selected', async () => {
    getProviderSettings.mockResolvedValue({});
    const { result } = renderHook(() => useStartNewSession());

    act(() => result.current());

    await vi.waitFor(() => expect(getDraftConfig(DRAFT_ID)?.projectId).toBeNull());
    expect(clearProjectFilter).not.toHaveBeenCalled();
    expect(realUseDraftReturnTarget.getState().returnThreadId).toBe(SOURCE_THREAD_ID);
  });
});
