/** A fresh draft under a one-project scope skips the picker: it is seeded once, and never over something newer. */
import type { ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { AdapterInfo } from '@qlan-ro/mainframe-types';
import { getProviderSettings } from '@/lib/api/settings';
import { resetAdapters, seedAdapters } from '@/store/adapters';
import { useSessionFilters } from '@/store/session-filters';
import { useSettingsStore } from '@/store/settings';
import { DaemonPortProvider } from '../../runtime/daemon-port-context';
import { getDraftConfig, setDraftConfig } from '../../runtime/draft-config';
import { useNewThreadReady } from '../../runtime/new-thread-ready-store';
import { markDraftDiscarded } from '../discarded-drafts';
import { rescopeNewThreadDraft } from '../reset-new-thread-draft';
import { useNewThreadAutoConfig } from '../use-new-thread-auto-config';

const aui = vi.hoisted(() => ({
  threadListItem: { id: '', status: '' },
  thread: { messages: [] as object[] },
}));
vi.mock('@assistant-ui/react', () => ({ useAuiState: (select: (s: typeof aui) => unknown) => select(aui) }));
vi.mock('@/lib/api/settings', () => ({ getProviderSettings: vi.fn() }));
vi.mock('@/lib/api/adapters', () => ({ getEffectiveModel: vi.fn(async () => null) }));

const ID = '__LOCALID_x';
const adapter = (id: string) =>
  ({
    id,
    name: id,
    description: '',
    installed: true,
    models: [{ id: 'm', label: 'M' }],
    capabilities: {},
  }) as unknown as AdapterInfo;
const scopeTo = (...ids: string[]) => useSessionFilters.setState({ filterProjectIds: new Set(ids) });
const wrapper = ({ children }: { children: ReactNode }) => (
  <DaemonPortProvider port={31415}>{children}</DaemonPortProvider>
);
const mount = () => renderHook(() => useNewThreadAutoConfig(), { wrapper });

beforeEach(() => {
  vi.mocked(getProviderSettings).mockReset().mockResolvedValue({});
  rescopeNewThreadDraft(ID);
  resetAdapters();
  scopeTo('proj-42');
  aui.threadListItem = { id: ID, status: 'new' };
  aui.thread.messages = [];
});

it('waits for the adapter catalog, then seeds the scoped project once across re-renders', async () => {
  let answer!: (settings: Awaited<ReturnType<typeof getProviderSettings>>) => void;
  vi.mocked(getProviderSettings).mockReturnValue(new Promise((resolve) => (answer = resolve)));
  useSettingsStore.getState().loadGeneral({ defaultAdapterId: 'codex' });
  const { rerender } = mount();
  expect(getProviderSettings).not.toHaveBeenCalled();

  act(() => seedAdapters([adapter('claude'), adapter('codex')]));
  // An effect restarted by every render made React throw #185.
  rerender();
  rerender();
  expect(getProviderSettings).toHaveBeenCalledExactlyOnceWith(31415);

  await act(async () => answer({}));
  expect(getDraftConfig(ID)).toMatchObject({ projectId: 'proj-42', adapterId: 'codex' });
  expect(useNewThreadReady.getState().isReady(ID)).toBe(true);
});

it.each([
  ['the scope is empty (All view)', () => scopeTo()],
  ['the scope names two projects', () => scopeTo('proj-42', 'proj-43')],
  ['the draft is already ready', () => useNewThreadReady.getState().markReady(ID)],
  ['the draft already has a setup', () => setDraftConfig(ID, { projectId: 'proj-old', adapterId: 'claude' })],
  ['the thread is a saved chat', () => (aui.threadListItem = { id: 'chat-123', status: 'new' })],
  ['the thread is no longer new', () => (aui.threadListItem = { id: ID, status: 'regular' })],
  ['the thread has messages', () => (aui.thread.messages = [{ id: 'm1' }])],
  // The discard has cleared the slot but the switch away from it has not landed yet.
  ['the draft was just discarded', () => markDraftDiscarded(ID)],
  // A later, adapter-less attempt would win over the explicit one (#359).
  ['an explicit setup is on its way', () => void useNewThreadReady.getState().beginInitialization(ID, vi.fn())],
])('seeds nothing when %s', (_when, arrange) => {
  seedAdapters([adapter('claude')]);
  arrange();
  mount();
  expect(getProviderSettings).not.toHaveBeenCalled();
});
