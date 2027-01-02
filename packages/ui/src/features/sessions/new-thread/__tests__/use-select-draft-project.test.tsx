/** The welcome screen's picker moves the draft on screen: no thread switch, so cancel still returns to the previous session. */
import type { ReactNode } from 'react';
import { renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { AdapterInfo } from '@qlan-ro/mainframe-types';
import { draftItemsOf, useDraftContent } from '@/features/chat/composer/draft-content/draft-content-store';
import { getEffectiveModel } from '@/lib/api/adapters';
import { getProviderSettings } from '@/lib/api/settings';
import { seedAdapters } from '@/store/adapters';
import { useSettingsStore } from '@/store/settings';
import { useSidebarPrefs } from '@/store/sidebar-prefs';
import { DaemonPortProvider } from '../../runtime/daemon-port-context';
import { chooseUnplaced } from '../unplaced-draft';
import { reinitializeDraftAdapter } from '../initialize-draft';
import { getDraftConfig, patchDraftConfig, setDraftConfig, useDraftConfigStore } from '../../runtime/draft-config';
import { useNewThreadReady } from '../../runtime/new-thread-ready-store';
import { isDraftDiscarded, markDraftDiscarded } from '../discarded-drafts';
import { useOpenNewThreadDraft } from '../use-open-new-thread-draft';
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
const hidden = () => useSidebarPrefs.getState().hiddenProjects;
const hide = (...hiddenProjects: string[]) => useSidebarPrefs.setState({ hiddenProjects });

beforeEach(() => {
  vi.clearAllMocks();
  threads.ids = { newThreadId: ID, mainThreadId: 'chat-7' };
  vi.mocked(getProviderSettings).mockResolvedValue({});
  seedAdapters([{ id: 'gemini', installed: true, models: [{ id: 'm', label: 'M' }] } as unknown as AdapterInfo]);
  useSettingsStore.getState().loadGeneral({ defaultAdapterId: 'gemini' });
  useDraftConfigStore.setState({ drafts: new Map() });
  useDraftContent.setState({ byThread: {} });
  hide();
});

it.each([
  ['shows a hidden project again', 'proj-b', ['proj-a']],
  ['leaves the hidden ones hidden for another project', 'proj-c', ['proj-a', 'proj-b']],
  ['leaves them hidden for "No project"', null, ['proj-a', 'proj-b']],
])('sets the draft up afresh and %s', async (_what, projectId, after) => {
  hide('proj-a', 'proj-b');
  markDraftDiscarded(ID);
  await pick(projectId);
  expect(hidden()).toEqual(after);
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
  hide('proj-b');
  await pick('proj-b');
  expect(getProviderSettings).toHaveBeenCalledTimes(1);
  expect(hidden()).toEqual(['proj-b']);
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

it.each(['pending', 'failed'])('keeps Interactive after Undo of a %s project switch and New session', async (load) => {
  threads.ids.mainThreadId = ID;
  await pick('a');
  patchDraftConfig(ID, { permissionMode: 'yolo' });
  useDraftContent
    .getState()
    .add(ID, [{ kind: 'code', filePath: 'a', startLine: 1, endLine: 1, lineContent: 'a', note: 'n' }]);

  let finish!: () => void;
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  vi.mocked(getProviderSettings).mockImplementationOnce(async () => {
    if (load === 'failed') throw new Error('offline');
    await pending;
    return {};
  });
  const moving = pick('b');
  if (load === 'failed') await moving;

  const [, { action }] = toast.info.mock.lastCall as [string, { action: { onClick: () => void } }];
  action.onClick();
  expect(getDraftConfig(ID)?.projectId).toBe('a');
  expect(draftItemsOf(ID)).toHaveLength(1);
  patchDraftConfig(ID, { permissionMode: 'default' });

  const open = renderHook(() => useOpenNewThreadDraft(), { wrapper }).result.current;
  await open({ projectId: 'd' });
  finish();
  await moving;
  expect(getDraftConfig(ID)).toMatchObject({ projectId: 'd', permissionMode: 'default' });
});

const pickSettings = { model: 'm', effort: 'high', permissionMode: 'default' } as const;

it('carries the picked provider, model, effort and Interactive to the next project', async () => {
  const gemini = { id: 'gemini', installed: true, models: [{ id: 'first' }, { id: 'm' }] };
  const adapters = [gemini, { ...gemini, id: 'other' }] as unknown as AdapterInfo[];
  seedAdapters(adapters);
  vi.mocked(getProviderSettings).mockResolvedValue({ gemini: { defaultMode: 'yolo' } });
  await pick('a');
  patchDraftConfig(ID, pickSettings);
  useSettingsStore.getState().loadGeneral({ defaultAdapterId: 'other' });
  await pick('b');
  expect(getDraftConfig(ID)).toMatchObject({ projectId: 'b', adapterId: 'gemini', ...pickSettings });
});

it('keeps permissions across providers and remembers the model and effort of each', async () => {
  const gemini = { id: 'gemini', capabilities: {}, installed: true, models: [{ id: 'first' }, { id: 'm' }] };
  const adapters = [gemini, { ...gemini, id: 'other' }] as unknown as AdapterInfo[];
  seedAdapters(adapters);
  vi.mocked(getProviderSettings).mockResolvedValue({ other: { defaultMode: 'yolo' } });
  await pick('a');
  patchDraftConfig(ID, pickSettings);
  const change = (adapterId: string) =>
    reinitializeDraftAdapter({
      localId: ID,
      port: 1,
      projectId: 'a',
      defaultAdapterId: null,
      adapters,
      adapterId,
    });
  const other = await change('other');
  expect.soft(other.permissionMode).toBe('default');
  patchDraftConfig(ID, { effort: 'low' });
  expect(await change('gemini')).toMatchObject(pickSettings);
  expect(await change('other')).toMatchObject({ effort: 'low', permissionMode: 'default' });
});

it('leaves a draft in its worktree when the checked project is picked again', async () => {
  await pick('a');
  patchDraftConfig(ID, { worktreePath: '/topic', branchName: 'topic', ...pickSettings });
  const draft = getDraftConfig(ID);
  await pick('a');
  expect(getDraftConfig(ID)).toEqual(draft);
});

it('remembers a provider’s picks made before a project is chosen', async () => {
  chooseUnplaced(ID, { adapterId: 'gemini', ...pickSettings });
  chooseUnplaced(ID, { adapterId: 'other', model: 'second', effort: 'low' });
  chooseUnplaced(ID, { adapterId: 'gemini' });
  await pick('a');
  expect(getDraftConfig(ID)).toMatchObject(pickSettings);
});

const cliAdapters: AdapterInfo[] = ['claude', 'codex'].map((id) => ({
  id,
  name: id,
  description: '',
  installed: true,
  capabilities: { planMode: true, autoMode: id === 'claude' },
  models: [
    { id: 'old', label: 'Old' },
    { id: 'new', label: 'New', supportsFast: true },
  ],
}));

it.each(['claude', 'codex'])(
  'takes the latest permission and %s model while the next project loads',
  async (adapterId) => {
    seedAdapters(cliAdapters);
    useSettingsStore.getState().loadGeneral({ defaultAdapterId: 'claude' });
    vi.mocked(getProviderSettings).mockResolvedValue({
      claude: { defaultFast: 'true' },
      codex: { defaultFast: 'true' },
    });
    await pick('a');
    patchDraftConfig(ID, { permissionMode: 'yolo' });
    let finish!: (model: string) => void;
    const loading = new Promise<string>((resolve) => {
      finish = resolve;
    });
    vi.mocked(getEffectiveModel).mockClear().mockReturnValueOnce(loading);
    if (adapterId === 'codex') vi.mocked(getEffectiveModel).mockResolvedValueOnce('new');
    const moving = pick('b');
    await vi.waitFor(() => expect(getEffectiveModel).toHaveBeenCalled());
    chooseUnplaced(ID, { permissionMode: 'default' });
    chooseUnplaced(ID, { adapterId, model: 'new' });
    finish('old');
    await moving;
    expect(getDraftConfig(ID)).toMatchObject({
      projectId: 'b',
      adapterId,
      model: 'new',
      fast: true,
      permissionMode: 'default',
      cliModel: adapterId === 'claude' ? 'old' : 'new',
    });
  },
);

it('keeps Interactive on Codex across projects and restores Auto on Claude', async () => {
  seedAdapters(cliAdapters);
  useSettingsStore.getState().loadGeneral({ defaultAdapterId: 'claude' });
  await pick('a');
  patchDraftConfig(ID, { permissionMode: 'auto' });
  const switchTo = (adapterId: string, projectId: string) =>
    reinitializeDraftAdapter({
      localId: ID,
      port: 1,
      projectId,
      defaultAdapterId: null,
      adapters: cliAdapters,
      adapterId,
    });
  expect((await switchTo('codex', 'a')).permissionMode).toBe('default');
  await pick('b');
  expect(getDraftConfig(ID)).toMatchObject({ adapterId: 'codex', projectId: 'b', permissionMode: 'default' });
  expect((await switchTo('claude', 'b')).permissionMode).toBe('auto');
});
