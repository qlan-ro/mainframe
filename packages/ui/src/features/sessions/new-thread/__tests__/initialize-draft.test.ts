/** The snapshot a draft starts with, and which of two overlapping setups wins it. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdapterInfo, AdapterModel, ProviderConfig } from '@qlan-ro/mainframe-types';

const { getAdapters, getEffectiveModel, getProviderSettings } = vi.hoisted(() => ({
  getAdapters: vi.fn(),
  getEffectiveModel: vi.fn(),
  getProviderSettings: vi.fn(),
}));
vi.mock('@/lib/api/adapters', () => ({ getAdapters, getEffectiveModel }));
vi.mock('@/lib/api/settings', () => ({ getProviderSettings }));

import { getDraftConfig, setDraftConfig, useDraftConfigStore, type DraftCfg } from '../../runtime/draft-config';
import { useNewThreadReady } from '../../runtime/new-thread-ready-store';
import { initializeDraft, reinitializeDraftAdapter, type DraftChoice } from '../initialize-draft';
import { chooseUnplaced } from '../unplaced-draft';
import { startingEffort } from '@/features/chat/composer/config-toolbar/model-picker/picker-effort';

const ID = '__LOCALID_1';
const adapter = (id: string, installed: boolean, models: AdapterModel[]): AdapterInfo => ({
  id,
  name: id,
  description: '',
  installed,
  models,
  capabilities: { planMode: true },
});
const CLAUDE_MODELS: AdapterModel[] = [
  { id: 'default', label: 'Use Codex’s setting', isDefault: true },
  { id: 'fable', label: 'Fable 5.1', resolvedModel: 'claude-fable-5-1' },
  { id: 'claude-opus-5', label: 'Opus 5' },
];
const CODEX_MODELS: AdapterModel[] = [{ id: 'gpt-5', label: 'GPT-5', isDefault: true, supportedEfforts: ['high'] }];
const adapters = [adapter('claude', true, CLAUDE_MODELS), adapter('codex', true, CODEX_MODELS)];
const args = { localId: ID, projectId: 'p1', port: 31415, defaultAdapterId: null, adapters };

const SNAPSHOT: DraftCfg = {
  projectId: 'p1',
  adapterId: 'claude',
  model: 'default',
  permissionMode: 'acceptEdits',
  planMode: true,
  effort: 'low',
  fast: false,
  ultracode: false,
  adaptiveThinking: false,
};

type Settings = Record<string, ProviderConfig>;
/** Holds the next provider-settings request until it is answered. */
function holdSettings() {
  let resolve!: (settings: Settings) => void;
  let reject!: (error: Error) => void;
  getProviderSettings.mockReturnValueOnce(new Promise<Settings>((res, rej) => ([resolve, reject] = [res, rej])));
  return { resolve, reject };
}
const state = () => {
  const { isReady, getInitialization } = useNewThreadReady.getState();
  return { status: getInitialization(ID).status, ready: isReady(ID), draft: getDraftConfig(ID) };
};

beforeEach(() => {
  getProviderSettings.mockReset().mockResolvedValue({});
  getEffectiveModel.mockReset().mockResolvedValue(null);
  useDraftConfigStore.setState({ drafts: new Map() });
  useNewThreadReady.setState({ readyIds: new Set(), initializations: new Map() });
});

describe('initializeDraft', () => {
  it('stores a complete snapshot of its own once the provider settings arrive, then is ready', async () => {
    const settings = holdSettings();
    const result = initializeDraft(args);
    expect(state()).toEqual({ status: 'initializing', ready: false, draft: undefined });

    const claude: ProviderConfig = { defaultMode: 'acceptEdits', defaultPlanMode: 'true', defaultEffort: 'low' };
    settings.resolve({ claude });
    await result;
    claude.defaultEffort = 'medium';
    expect(state()).toEqual({ status: 'ready', ready: true, draft: SNAPSHOT });
    expect(getDraftConfig(ID)).toStrictEqual(SNAPSHOT);
  });

  it('starts with what was picked before the project, once', async () => {
    chooseUnplaced(ID, { permissionMode: 'yolo', model: 'fable' });
    chooseUnplaced(ID, { adapterId: 'codex' });
    await initializeDraft(args);
    expect(getDraftConfig(ID)).toMatchObject({
      projectId: 'p1',
      adapterId: 'codex',
      model: 'default',
      permissionMode: 'yolo',
    });
    await initializeDraft(args);
    expect(getDraftConfig(ID)).toMatchObject({ adapterId: 'claude', model: 'default', permissionMode: 'default' });
  });

  it('keeps "No project" and temporary as they were passed', async () => {
    await initializeDraft({ ...args, projectId: null, temporary: true });
    expect(getDraftConfig(ID)).toMatchObject({ projectId: null, temporary: true });
  });

  it.each<[string, string | null, [string, boolean][], string]>([
    [
      'the configured default, over one installed first',
      'codex',
      [
        ['claude', true],
        ['codex', false],
      ],
      'codex',
    ],
    [
      'the first installed one without a default',
      null,
      [
        ['claude', false],
        ['codex', true],
      ],
      'codex',
    ],
    [
      'claude when nothing is installed',
      null,
      [
        ['codex', false],
        ['claude', false],
      ],
      'claude',
    ],
  ])('starts on %s', async (_which, defaultAdapterId, catalog, adapterId) => {
    const listed = catalog.map(([id, installed]) => adapter(id, installed, CODEX_MODELS));
    await initializeDraft({ ...args, defaultAdapterId, adapters: listed });
    expect(getDraftConfig(ID)).toMatchObject({ adapterId });
  });

  it.each<[string, string, string | undefined, string | null, Partial<DraftCfg>]>([
    [
      'inherits what the project’s CLI uses',
      'claude',
      undefined,
      'claude-fable-5-1',
      { model: 'default', cliModel: 'claude-fable-5-1' },
    ],
    [
      'inherits Codex’s too, not its recommended model',
      'codex',
      undefined,
      'gpt-private',
      { model: 'default', cliModel: 'gpt-private' },
    ],
    ['inherits without naming it when the CLI cannot', 'claude', undefined, null, { model: 'default' }],
    [
      'overrides the CLI with the model set in Mainframe',
      'claude',
      'claude-opus-5',
      'unasked',
      { model: 'claude-opus-5' },
    ],
    ['keeps a set model the catalog lacks', 'claude', 'private-model', 'unasked', { model: 'private-model' }],
    [
      'keeps a pinned model the catalog has only an alias of',
      'claude',
      'claude-fable-5-1',
      'unasked',
      { model: 'claude-fable-5-1' },
    ],
  ])('%s', async (_what, adapterId, defaultModel, cliModel, expected) => {
    getProviderSettings.mockResolvedValue({ [adapterId]: { defaultModel } });
    getEffectiveModel.mockResolvedValue(cliModel);
    const { model, cliModel: inherited } = await initializeDraft({ ...args, defaultAdapterId: adapterId });
    expect({ model, cliModel: inherited }).toEqual(expected);
    expect(getEffectiveModel.mock.calls).toEqual(defaultModel ? [] : [[31415, adapterId, 'p1', undefined]]);
  });

  it('keeps the prior snapshot on an error, and can be retried', async () => {
    const prior = { ...SNAPSHOT, projectId: 'prior' };
    setDraftConfig(ID, prior);
    getProviderSettings.mockRejectedValueOnce(new Error('settings unavailable'));
    await expect(initializeDraft(args)).rejects.toThrow('settings unavailable');
    expect(state()).toEqual({ status: 'error', ready: false, draft: prior });

    const settings = holdSettings();
    const retried = useNewThreadReady.getState().getInitialization(ID).retry!();
    expect(state().status).toBe('initializing');
    settings.resolve({});
    await retried;
    expect(state()).toMatchObject({ status: 'ready', ready: true, draft: { projectId: 'p1' } });
  });

  it('does not bring back a draft cleared meanwhile', async () => {
    const settings = holdSettings();
    const result = initializeDraft(args);
    useNewThreadReady.getState().clearReady(ID);
    settings.resolve({});
    await result;
    expect(state()).toEqual({ status: 'idle', ready: false, draft: undefined });
  });

  it('takes nothing from a cancelled setup whose settings arrive before its replacement’s', async () => {
    const [oldSettings, settings] = [holdSettings(), holdSettings()];
    const old = initializeDraft(args);
    const { attempt } = useNewThreadReady.getState().getInitialization(ID);
    useNewThreadReady.getState().cancelInitialization(ID, attempt!);
    const current = initializeDraft(args);
    oldSettings.resolve({ claude: { defaultMode: 'yolo' } });
    await old;
    expect(state()).toEqual({ status: 'initializing', ready: false, draft: undefined });

    settings.resolve({ claude: { defaultMode: 'acceptEdits' } });
    await current;
    expect(state()).toMatchObject({ status: 'ready', ready: true, draft: { permissionMode: 'acceptEdits' } });
  });

  it('takes nothing from a superseded setup whose settings arrive last, temporary least of all', async () => {
    const [oldSettings, settings] = [holdSettings(), holdSettings()];
    const old = initializeDraft({ ...args, temporary: true });
    settings.resolve({ claude: { defaultMode: 'acceptEdits' } });
    await initializeDraft(args);
    oldSettings.resolve({ claude: { defaultMode: 'yolo' } });
    await old;
    expect(state()).toMatchObject({ status: 'ready', ready: true, draft: { permissionMode: 'acceptEdits' } });
    expect(getDraftConfig(ID)).not.toHaveProperty('temporary');
  });
});

describe('reinitializeDraftAdapter', () => {
  const open = (draft: DraftCfg) => {
    setDraftConfig(ID, draft);
    useNewThreadReady.getState().markReady(ID);
  };

  it('keeps the draft ready as it was while switching, and after a failure', async () => {
    open(SNAPSHOT);
    const settings = holdSettings();
    const result = reinitializeDraftAdapter({ ...args, adapterId: 'codex' });
    expect(state()).toEqual({ status: 'ready', ready: true, draft: SNAPSHOT });

    settings.reject(new Error('settings unavailable'));
    await expect(result).rejects.toThrow('settings unavailable');
    expect(state()).toEqual({ status: 'ready', ready: true, draft: SNAPSHOT });
  });

  it('takes the new adapter’s settings, and keeps the worktree, the task and temporary', async () => {
    const chosen = {
      worktreePath: '/repo/.worktrees/feature',
      branchName: 'feature',
      pendingWorktree: { baseBranch: 'main', branchName: 'feature-next' },
      temporary: true,
      taskKey: 'todo:t1' as const,
      task: { title: 'Fix the total', prompt: 'Work on this task: Fix the total' },
    };
    open({ ...SNAPSHOT, ...chosen });
    getProviderSettings.mockResolvedValue({ codex: { defaultMode: 'yolo', defaultEffort: 'high' } });
    await reinitializeDraftAdapter({ ...args, adapterId: 'codex' });
    const place = { folder: chosen.worktreePath };
    expect(getEffectiveModel).toHaveBeenCalledExactlyOnceWith(31415, 'codex', 'p1', place);
    expect(state()).toEqual({
      status: 'ready',
      ready: true,
      draft: { ...SNAPSHOT, ...chosen, adapterId: 'codex', permissionMode: 'yolo', planMode: false, effort: 'high' },
    });
  });

  it('lets the latest switch win, adding nothing the draft did not have', async () => {
    open(SNAPSHOT);
    const [oldSettings, settings] = [holdSettings(), holdSettings()];
    const old = reinitializeDraftAdapter({ ...args, adapterId: 'codex' });
    const latest = reinitializeDraftAdapter({ ...args, adapterId: 'claude' });
    settings.resolve({ claude: { defaultMode: 'acceptEdits', defaultEffort: 'medium' } });
    await latest;
    oldSettings.resolve({ codex: { defaultMode: 'yolo', defaultEffort: 'high' } });
    await old;

    expect(getDraftConfig(ID)).toStrictEqual({ ...SNAPSHOT, planMode: false, effort: 'medium' });
    expect(state().ready).toBe(true);
  });

  const OPUS_55: AdapterModel = {
    id: 'claude-opus-5-5',
    label: 'Opus 5.5',
    supportsUltracode: true,
    supportedEfforts: ['low', 'medium', 'high', 'xhigh'],
  };
  const OPUS_46: AdapterModel = {
    id: 'claude-opus-4-6',
    label: 'Opus 4.6',
    supportedEfforts: ['low', 'medium', 'high'],
  };
  const claude: ProviderConfig = { defaultModel: OPUS_55.id, defaultEffort: 'low', defaultUltracode: 'true' };

  it.each<[string, DraftChoice, Partial<DraftCfg>]>([
    ['by name, at the effort its preview shows', { model: OPUS_46.id }, { effort: 'low', ultracode: false }],
    ['with a bar, at that bar', { model: OPUS_46.id, effort: 'medium' }, { effort: 'medium', ultracode: false }],
    ['the default model, as Settings has it', { model: OPUS_55.id }, { effort: 'xhigh', ultracode: true }],
  ])('resolves a model chosen while loading %s', async (_how, choice, expected) => {
    open({ ...SNAPSHOT, adapterId: 'codex', model: 'gpt-5', effort: null });
    getProviderSettings.mockResolvedValue({ claude });
    const catalog = [adapter('claude', true, [OPUS_55, OPUS_46]), adapters[1]!];
    const draft = await reinitializeDraftAdapter({ ...args, adapters: catalog, adapterId: 'claude', choice });

    expect(draft).toMatchObject({ adapterId: 'claude', model: choice.model, ...expected });
    if (choice.effort) return;
    const target = choice.model === OPUS_46.id ? OPUS_46 : OPUS_55;
    expect(startingEffort('claude', target, claude).level).toBe(draft.effort);
  });
});

it('initializes on the destination worker before its adapter list reaches the store', async () => {
  getAdapters.mockResolvedValueOnce([adapter('codex', true, CODEX_MODELS)]);
  await initializeDraft({ ...args, adapters: [] });
  expect(getDraftConfig(ID)).toMatchObject({ adapterId: 'codex', projectId: 'p1' });
});
