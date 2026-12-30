/** A draft's first send: one daemon chat per draft, kept for a retry, cleaned up when the draft is abandoned. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdapterInfo, Chat } from '@qlan-ro/mainframe-types';
import { getEffectiveModel } from '../../../../lib/api/adapters';
import { archiveChat, discardChat } from '../../../../lib/api/chats';
import { createAcpSession } from '../../../../lib/daemon/acp-sessions';
import { applySetupConfig } from '../../../../lib/daemon/acp-session-config';
import { enableWorktree } from '../../../../lib/api/git';
import { mfToast } from '../../../../lib/toast';
import { useAdaptersStore } from '../../../../store/adapters';
import { resetNewThreadDraft } from '../../new-thread/reset-new-thread-draft';
import { useDraftReturnTarget } from '../../new-thread/use-draft-return-target';
import { getDraftConfig, setDraftConfig, type DraftCfg } from '../draft-config';
import { clearDiscardedChatId, getDiscardedChatIds } from '../ghost-chat-queue';
import { createForLocal, isCreateInFlight, isCreatePending, subscribeCreateLifecycle } from '../new-thread-coordinator';
import { useNewThreadReady } from '../new-thread-ready-store';

vi.mock('../../../../lib/api/adapters');
vi.mock('../../../../lib/api/chats');
vi.mock('../../../../lib/daemon/acp-sessions');
vi.mock('../../../../lib/daemon/acp-session-config');
vi.mock('../../../../lib/api/git');
vi.mock('../../../../lib/toast', () => ({ mfToast: { error: vi.fn() } }));

const ID = '__LOCALID_a';
const PORT = 31415;
const SNAPSHOT: DraftCfg = {
  projectId: 'p1',
  adapterId: 'claude',
  model: 'snapshot-model',
  permissionMode: 'default',
  planMode: false,
  effort: null,
  fast: false,
  ultracode: false,
  adaptiveThinking: false,
};
const DRAFT = { projectId: 'p1', model: 'snapshot-model', permissionMode: 'default' };
const WORKTREE = { worktreePath: '/wt/feat', branchName: 'feat/x' };
const PENDING_WORKTREE = { pendingWorktree: { baseBranch: 'main', branchName: 'feat/new' } };

const send = () => createForLocal(ID, PORT);
const stash = (cfg: Partial<DraftCfg> = {}) => {
  setDraftConfig(ID, { ...SNAPSHOT, ...cfg });
  useNewThreadReady.getState().markReady(ID);
};
const draftState = () => ({
  project: getDraftConfig(ID)?.projectId,
  ready: useNewThreadReady.getState().isReady(ID),
  returnTo: useDraftReturnTarget.getState().returnThreadId,
  pending: isCreatePending(ID),
  inFlight: isCreateInFlight(ID),
});
const KEPT = { project: 'p1', ready: true, returnTo: 'chat-T', pending: false };
const COMMITTED = { project: undefined, ready: false, returnTo: null, pending: false, inFlight: false };
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  return {
    promise: new Promise<T>((done, fail) => {
      resolve = done;
      reject = fail;
    }),
    resolve: (value: T) => resolve(value),
    reject: (reason?: unknown) => reject(reason),
  };
}

let created: number;
beforeEach(() => {
  vi.resetAllMocks();
  created = 0;
  vi.mocked(createAcpSession).mockImplementation(async () => ({ id: `chat-${(created += 1)}` }) as Chat);
  vi.mocked(archiveChat).mockResolvedValue({ worktree: null });
  vi.mocked(discardChat).mockResolvedValue(undefined);
  useDraftReturnTarget.getState().setReturnTarget('chat-T');
  useAdaptersStore.setState({ byId: {} });
});
afterEach(() => resetNewThreadDraft(ID));

it.each<[string, Partial<DraftCfg>, unknown[], unknown[][]]>([
  [
    'a task’s draft',
    { taskKey: 'todo:t1', requestId: 'start-1' },
    ['claude', { ...DRAFT, taskKey: 'todo:t1', requestId: 'start-1' }],
    [],
  ],
  [
    'a mapped input on the worker’s default checkout',
    { inputFolders: ['/srv/stock'] },
    ['claude', { ...DRAFT, inputFolders: ['/srv/stock'] }],
    [],
  ],
  [
    'an existing worktree',
    { projectId: 'p2', adapterId: 'codex', model: 'gpt-5', permissionMode: 'plan', ...WORKTREE },
    [
      'codex',
      { projectId: 'p2', worktree: { path: '/wt/feat', branchName: 'feat/x' }, model: 'gpt-5', permissionMode: 'plan' },
    ],
    [],
  ],
  [
    'a new worktree, made once the chat exists',
    PENDING_WORKTREE,
    ['claude', DRAFT],
    [[PORT, 'chat-1', 'main', 'feat/new', undefined]],
  ],
  [
    'a new worktree with what its form showed, less what was left unticked',
    {
      ...PENDING_WORKTREE,
      worktreeContents: {
        projectId: DRAFT.projectId,
        files: ['.env'],
        copy: true,
        commands: ['pnpm install'],
        run: false,
      },
    },
    ['claude', DRAFT],
    [[PORT, 'chat-1', 'main', 'feat/new', { copyFiles: ['.env'], commands: [] }]],
  ],
  [
    'a new worktree, not with what the form showed for another folder',
    {
      ...PENDING_WORKTREE,
      worktreeContents: {
        ...{ projectId: DRAFT.projectId, files: ['.env'], copy: true, commands: ['pnpm install'], run: false },
        folder: '/srv/other',
      },
    },
    ['claude', DRAFT],
    [[PORT, 'chat-1', 'main', 'feat/new', undefined]],
  ],
  [
    'no project, whatever worktree it still holds',
    { projectId: null, ...WORKTREE, ...PENDING_WORKTREE },
    ['claude', { model: 'snapshot-model', permissionMode: 'default' }],
    [],
  ],
  [
    'a temporary session, whatever worktree it still holds',
    { temporary: true, ...WORKTREE, ...PENDING_WORKTREE },
    ['claude', { ...DRAFT, temporary: true }],
    [],
  ],
])('creates the chat for %s and retires the draft', async (_what, cfg, create, worktrees) => {
  stash(cfg);
  await expect(send()).resolves.toEqual({ remoteId: 'chat-1' });
  expect(vi.mocked(createAcpSession).mock.calls).toStrictEqual([[PORT, ...create]]);
  expect(vi.mocked(enableWorktree).mock.calls).toEqual(worktrees);
  expect(draftState()).toEqual(COMMITTED);
});

it('fails creation and keeps the draft when the new worktree cannot be made, then retries on retry', async () => {
  vi.mocked(enableWorktree).mockRejectedValueOnce(new Error('branch exists'));
  stash(PENDING_WORKTREE);
  await expect(send()).rejects.toThrow(/branch exists/);
  expect(applySetupConfig).not.toHaveBeenCalled();
  expect(mfToast.error).not.toHaveBeenCalled();
  expect(draftState()).toEqual({ ...KEPT, inFlight: true });

  await expect(send()).resolves.toEqual({ remoteId: 'chat-1' });
  expect(createAcpSession).toHaveBeenCalledTimes(1);
  expect(enableWorktree).toHaveBeenCalledTimes(2);
  expect(applySetupConfig).toHaveBeenCalledTimes(1);
  expect(draftState()).toEqual(COMMITTED);
});

it.each<[string, DraftCfg | undefined, RegExp]>([
  ['no draft', undefined, /no draft config/],
  ['a draft never initialized', { projectId: 'p1', adapterId: 'claude' }, /incomplete draft config.*model/],
  ['a draft with no permission mode', { ...SNAPSHOT, permissionMode: undefined }, /incomplete.*: permissionMode$/],
])('creates nothing for %s', async (_what, cfg, message) => {
  if (cfg) setDraftConfig(ID, cfg);
  await expect(send()).rejects.toThrow(message);
  expect(createAcpSession).not.toHaveBeenCalled();
});

it.each<[string, Partial<DraftCfg>, string]>([
  ['a model picked without it', { model: 'older' }, 'medium'],
  ['the CLI’s own model without it', { model: 'default', cliModel: 'older' }, 'medium'],
  ['the CLI’s own model, looked up when the draft does not hold it', { model: 'default' }, 'medium'],
  ['a model that has it', { model: 'newer' }, 'xhigh'],
])('sends the effort the picker shows for %s', async (_what, picked, effort) => {
  const models: AdapterInfo['models'] = [
    { id: 'older', label: 'Older', supportedEfforts: ['low', 'medium', 'high'], defaultEffort: 'medium' },
    { id: 'newer', label: 'Newer', supportedEfforts: ['low', 'medium', 'high', 'xhigh'] },
  ];
  useAdaptersStore.setState({ byId: { claude: { id: 'claude', name: 'Claude', models } as AdapterInfo } });
  vi.mocked(getEffectiveModel).mockResolvedValue('older');
  stash({ effort: 'xhigh', ...picked });
  await send();
  expect(vi.mocked(applySetupConfig).mock.lastCall?.[3]).toContainEqual(['effort', effort]);
});

describe('a stage that fails', () => {
  it('keeps the draft when the create itself fails, and a retry creates afresh', async () => {
    vi.mocked(createAcpSession).mockRejectedValueOnce(new Error('create failed'));
    stash();
    await expect(send()).rejects.toThrow('create failed');
    expect(draftState()).toEqual({ ...KEPT, inFlight: false });
    await expect(send()).resolves.toEqual({ remoteId: 'chat-1' });
    expect(createAcpSession).toHaveBeenCalledTimes(2);
    expect(draftState()).toEqual(COMMITTED);
  });

  it('keeps the created chat when its settings fail, and a retry finishes it from the original snapshot', async () => {
    vi.mocked(applySetupConfig).mockRejectedValueOnce(new Error('stage failed'));
    const pending: boolean[] = [];
    const unsubscribe = subscribeCreateLifecycle(() => pending.push(isCreatePending(ID)));
    stash({ planMode: true, effort: 'high', fast: true, adaptiveThinking: true });
    await expect(send()).rejects.toThrow('stage failed');
    expect(draftState()).toEqual({ ...KEPT, inFlight: true });

    stash({ projectId: 'p2', planMode: false, effort: 'low', fast: false });
    await expect(send()).resolves.toEqual({ remoteId: 'chat-1' });
    unsubscribe();
    expect(pending).toEqual([true, false, true, false]);
    expect(createAcpSession).toHaveBeenCalledTimes(1);
    const settings = [
      ['model', 'snapshot-model'],
      ['effort', 'high'],
      ['fast', true],
      ['ultracode', false],
      ['adaptive_thinking', true],
      ['mode', 'default'],
      ['plan', true],
    ];
    expect(vi.mocked(applySetupConfig).mock.calls).toEqual(Array(2).fill([PORT, 'claude', 'chat-1', settings]));
    expect(draftState()).toEqual(COMMITTED);
  });
});

it('shares one workflow between concurrent callers, in flight until the last stage is done', async () => {
  const chat = deferred<Chat>();
  const tuned = deferred<void>();
  vi.mocked(createAcpSession).mockReturnValueOnce(chat.promise);
  vi.mocked(applySetupConfig).mockReturnValueOnce(tuned.promise);
  stash();
  const first = send();
  expect(send()).toBe(first);
  expect(draftState()).toMatchObject({ pending: true, inFlight: true });
  chat.resolve({ id: 'chat-shared' } as Chat);
  await vi.waitFor(() => expect(applySetupConfig).toHaveBeenCalledTimes(1));
  expect(draftState()).toMatchObject({ pending: true, inFlight: true });
  tuned.resolve();
  await expect(first).resolves.toEqual({ remoteId: 'chat-shared' });
  expect(createAcpSession).toHaveBeenCalledTimes(1);
  expect(draftState()).toEqual(COMMITTED);
});

describe('an abandoned draft', () => {
  it.each<[string, Partial<DraftCfg>, unknown[][], unknown[][]]>([
    ['archives the chat it had created', {}, [[PORT, 'chat-1', false]], []],
    ['archives a chat on an existing worktree and keeps that worktree', WORKTREE, [[PORT, 'chat-1', false]], []],
    ['archives a chat whose worktree it made, asking to remove it', PENDING_WORKTREE, [[PORT, 'chat-1', true]], []],
    ['discards the temporary chat it had created, and has its row pruned', { temporary: true }, [], [[PORT, 'chat-1']]],
  ])('%s, and the reused id gets a fresh one', async (_what, draft, archived, discarded) => {
    vi.mocked(applySetupConfig).mockRejectedValueOnce(new Error('config failed'));
    stash(draft);
    await expect(send()).rejects.toThrow('config failed');
    resetNewThreadDraft(ID);
    expect(isCreateInFlight(ID)).toBe(false);

    stash({ projectId: 'fresh' });
    await expect(send()).resolves.toEqual({ remoteId: 'chat-2' });
    expect(createAcpSession).toHaveBeenLastCalledWith(PORT, 'claude', { ...DRAFT, projectId: 'fresh' });
    expect(vi.mocked(archiveChat).mock.calls).toEqual(archived);
    expect(vi.mocked(discardChat).mock.calls).toEqual(discarded);
    expect([...getDiscardedChatIds()]).toEqual(discarded.length ? ['chat-1'] : []);
    clearDiscardedChatId('chat-1');
  });

  it('whose create answers late archives that chat and leaves its replacement alone', async () => {
    const old = deferred<Chat>();
    const replacement = deferred<Chat>();
    vi.mocked(createAcpSession).mockReturnValueOnce(old.promise).mockReturnValueOnce(replacement.promise);
    stash();
    const abandoned = send();
    resetNewThreadDraft(ID);
    stash({ projectId: 'fresh' });
    const second = send();
    old.resolve({ id: 'chat-old' } as Chat);
    await expect(abandoned).rejects.toThrow(/closed before it started/);
    expect(draftState()).toEqual({ ...KEPT, project: 'fresh', pending: true, inFlight: true });

    replacement.resolve({ id: 'chat-new' } as Chat);
    await expect(second).resolves.toEqual({ remoteId: 'chat-new' });
    expect(vi.mocked(archiveChat).mock.calls).toEqual([[PORT, 'chat-old', false]]);
    expect(discardChat).not.toHaveBeenCalled();
    expect(draftState()).toEqual(COMMITTED);
  });

  it.each<[string, (d: ReturnType<typeof deferred<void>>) => void]>([
    ['succeeds', (d) => d.resolve(undefined)],
    ['fails', (d) => d.reject(new Error('git failed'))],
  ])(
    'waits for an in-flight worktree creation that %s before archiving, without blocking abandon',
    async (_what, settle) => {
      const worktree = deferred<void>();
      vi.mocked(enableWorktree).mockReturnValueOnce(worktree.promise);
      stash(PENDING_WORKTREE);
      const abandoned = send();
      await vi.waitFor(() => expect(enableWorktree).toHaveBeenCalledTimes(1));

      resetNewThreadDraft(ID);
      expect(isCreateInFlight(ID)).toBe(false);
      expect(archiveChat).not.toHaveBeenCalled();

      settle(worktree);
      await expect(abandoned).rejects.toThrow();
      expect(vi.mocked(archiveChat).mock.calls).toEqual([[PORT, 'chat-1', true]]);
    },
  );
});
