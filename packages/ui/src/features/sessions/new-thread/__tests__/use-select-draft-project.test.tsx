/** The welcome screen's picker re-scopes the draft on screen: no thread switch, so cancel still returns to the previous session. */
import type { ReactNode } from 'react';
import { renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { AdapterInfo } from '@qlan-ro/mainframe-types';
import { draftItemsOf, useDraftContent } from '@/features/chat/composer/draft-content/draft-content-store';
import { getProviderSettings } from '@/lib/api/settings';
import { seedAdapters } from '@/store/adapters';
import { useSessionFilters } from '@/store/session-filters';
import { useSettingsStore } from '@/store/settings';
import { DaemonPortProvider } from '../../runtime/daemon-port-context';
import { getDraftConfig, setDraftConfig, useDraftConfigStore } from '../../runtime/draft-config';
import { useNewThreadReady } from '../../runtime/new-thread-ready-store';
import { isDraftDiscarded, markDraftDiscarded } from '../discarded-drafts';
import { useSelectDraftProject } from '../use-select-draft-project';

const threads = vi.hoisted(() => ({
  ids: {} as { newThreadId: string | null; mainThreadId: string | null },
  switchToNewThread: vi.fn(),
}));
vi.mock('@assistant-ui/react', () => ({
  useAui: () => ({ threads: { getState: () => threads.ids, switchToNewThread: threads.switchToNewThread } }),
}));
const toast = vi.hoisted(() => ({ info: vi.fn(), error: vi.fn() }));
vi.mock('@/lib/toast', () => ({ mfToast: toast }));
vi.mock('@/lib/api/settings', () => ({ getProviderSettings: vi.fn() }));
vi.mock('@/lib/api/adapters', () => ({ getEffectiveModel: vi.fn(async () => null) }));

const ID = '__LOCALID_1';
const wrapper = ({ children }: { children: ReactNode }) => (
  <DaemonPortProvider port={31415}>{children}</DaemonPortProvider>
);
const pick = (projectId: string | null) =>
  renderHook(() => useSelectDraftProject(), { wrapper }).result.current(projectId);
const scope = () => [...useSessionFilters.getState().filterProjectIds];
const scopeTo = (ids: string[]) => useSessionFilters.setState({ filterProjectIds: new Set(ids) });

beforeEach(() => {
  vi.clearAllMocks();
  threads.ids = { newThreadId: ID, mainThreadId: 'chat-7' };
  vi.mocked(getProviderSettings).mockResolvedValue({});
  seedAdapters([{ id: 'gemini', installed: true, models: [{ id: 'm', label: 'M' }] } as unknown as AdapterInfo]);
  useSettingsStore.getState().loadGeneral({ defaultAdapterId: 'gemini' });
  useDraftConfigStore.setState({ drafts: new Map() });
  useDraftContent.setState({ byThread: {} });
  scopeTo([]);
});

it.each([
  ['clears a filter that points elsewhere', ['proj-a'], 'proj-b', []],
  ['keeps a filter on the picked project', ['proj-b'], 'proj-b', ['proj-b']],
  ['keeps a filter that names it among others', ['proj-a', 'proj-b'], 'proj-b', ['proj-a', 'proj-b']],
  ['keeps any filter for "No project"', ['proj-a'], null, ['proj-a']],
])('sets the draft up afresh and %s', async (_what, before, projectId, after) => {
  scopeTo(before);
  markDraftDiscarded(ID);
  await pick(projectId);
  expect(scope()).toEqual(after);
  expect(getProviderSettings).toHaveBeenCalledExactlyOnceWith(31415);
  expect(getDraftConfig(ID)).toMatchObject({ projectId, adapterId: 'gemini' });
  expect(useNewThreadReady.getState().isReady(ID)).toBe(true);
  expect(isDraftDiscarded(ID)).toBe(false);
  expect(threads.switchToNewThread).not.toHaveBeenCalled();
});

it.each([
  ['goes when another is picked, and a toast offers Undo', 'proj-b', true, 0],
  ['stays when the same one is picked again', 'proj-a', undefined, 1],
])('what belongs to the old project %s', async (_what, projectId, temporary, notes) => {
  setDraftConfig(ID, { projectId: 'proj-a', adapterId: 'claude', temporary });
  useDraftContent
    .getState()
    .add(ID, [{ kind: 'code', filePath: 'a', startLine: 1, endLine: 1, lineContent: 'a', note: 'n' }]);
  await pick(projectId);
  expect(draftItemsOf(ID)).toHaveLength(notes);
  expect(toast.info.mock.calls).toEqual(
    notes ? [] : [['Draft changed', expect.objectContaining({ description: 'Removed 1 code note' })]],
  );
  // A temporary session stays one across the reset (todo #346).
  expect(getDraftConfig(ID)?.temporary).toBe(temporary);
});

it('falls back to the thread on screen with no draft slot, and does nothing without a thread', async () => {
  threads.ids = { newThreadId: null, mainThreadId: '__LOCALID_9' };
  await pick('proj-b');
  expect(getDraftConfig('__LOCALID_9')?.projectId).toBe('proj-b');

  threads.ids = { newThreadId: null, mainThreadId: null };
  scopeTo(['proj-a']);
  await pick('proj-b');
  expect(getProviderSettings).toHaveBeenCalledTimes(1);
  expect(scope()).toEqual(['proj-a']);
});

it.each([new Error('daemon unreachable'), 'daemon unreachable'])(
  'toasts and resolves on failure: %j',
  async (error) => {
    vi.mocked(getProviderSettings).mockRejectedValue(error);
    await expect(pick('proj-b')).resolves.toBeUndefined();
    expect(toast.error).toHaveBeenCalledExactlyOnceWith('Couldn’t initialize session', {
      description: 'daemon unreachable',
    });
  },
);
