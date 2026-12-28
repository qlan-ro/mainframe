// @vitest-environment jsdom
/** useComposerTuning: what the composer toolbar shows for a chat or a draft, and where each control writes. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { AdapterInfo, Chat, CliDefaults } from '@qlan-ro/mainframe-types';
import type { DraftCfg } from '@/features/sessions/runtime/draft-config';

const { view, chats, setSessionOption, patchDraftConfig, reinitializeDraftAdapter, toast } = vi.hoisted(() => ({
  view: {
    thread: { isRunning: false, messages: [] as unknown[] },
    extras: undefined as unknown,
    draft: undefined as unknown,
  },
  chats: { setChatConfig: vi.fn(), switchChatProvider: vi.fn() },
  setSessionOption: vi.fn(),
  patchDraftConfig: vi.fn(),
  reinitializeDraftAdapter: vi.fn(),
  toast: { error: vi.fn() },
}));

vi.mock('@assistant-ui/react', () => ({
  useAuiState: (select: (s: { thread: typeof view.thread }) => unknown) => select({ thread: view.thread }),
}));
vi.mock('@/lib/api/settings', () => ({ getProviderSettings: vi.fn() }));
vi.mock('@/lib/api/chats', () => chats);
vi.mock('@/lib/daemon/acp-session-config', () => ({ setSessionOption, applySetupConfig: vi.fn() }));
vi.mock('@/lib/api/adapters', () => ({ getEffectiveModel: vi.fn(), getCliDefaults: vi.fn() }));
vi.mock('@/lib/toast', () => ({ mfToast: toast }));
vi.mock('../../../runtime/chat-extras', () => ({ useChatExtras: () => view.extras }));
vi.mock('@/features/sessions/runtime/draft-config', () => ({
  patchDraftConfig,
  getDraftConfig: () => view.draft,
  useDraftConfig: (localId: string | null) => (localId == null ? undefined : view.draft),
}));
vi.mock('@/features/sessions/new-thread/unplaced-draft', () => ({ useUnplacedDraft: () => undefined }));
vi.mock('@/features/sessions/new-thread/initialize-draft', () => ({ reinitializeDraftAdapter }));

import { useComposerTuning, useProviderDefaults, type ComposerTuningHook } from '../use-composer-tuning';
import { displayEffort, effectiveFeature } from '@/lib/model-tuning';
import { getCliDefaults, getEffectiveModel } from '@/lib/api/adapters';
import { getProviderSettings } from '@/lib/api/settings';
import { useSettingsStore } from '@/store/settings';

const PORT = 9988;
const LOCAL_ID = '__LOCALID_draft-test';
const CHAT_ID = 'chat-tuning-test';

const CLAUDE = {
  id: 'claude',
  name: 'Claude',
  models: [
    { id: 'claude-3-haiku', label: 'Haiku' },
    { id: 'claude-3-sonnet', label: 'Sonnet', isDefault: true },
    { id: 'claude-3-opus', label: 'Opus' },
  ],
} as AdapterInfo;
const CODEX = { id: 'codex', models: [{ id: 'gpt-6-astra', isDefault: true }] } as AdapterInfo;
const DRAFT: DraftCfg = {
  projectId: 'proj-draft',
  adapterId: 'claude',
  permissionMode: 'default',
  model: 'claude-3-sonnet',
  planMode: true,
  effort: 'high',
  fast: true,
  ultracode: false,
  adaptiveThinking: true,
};

const cli = (effort: CliDefaults['effort']): CliDefaults => ({ model: null, effort });

const loadProviders = useSettingsStore.getState().loadProviders;

/** The daemon chat, while the thread still has its local id: the gap right after a first send. */
function showChat(chat: Partial<Chat> = {}) {
  const chatConfig = { id: CHAT_ID, adapterId: 'claude', projectId: 'proj-1', ...chat };
  view.extras = { state: { chatId: LOCAL_ID, chatConfig }, port: PORT };
}

/** A new thread that has no daemon chat yet. */
function showDraft() {
  view.extras = { state: { chatId: LOCAL_ID, chatConfig: null }, port: PORT };
}

const renderTuning = (adapters: AdapterInfo[] = [CLAUDE, CODEX]) => renderHook(() => useComposerTuning(adapters));

beforeEach(() => {
  vi.resetAllMocks();
  for (const request of Object.values(chats)) request.mockResolvedValue(undefined);
  setSessionOption.mockResolvedValue([]);
  vi.mocked(getProviderSettings).mockResolvedValue({});
  vi.mocked(getCliDefaults).mockResolvedValue(cli(null));
  vi.mocked(getEffectiveModel).mockResolvedValue(null);
  view.thread = { isRunning: false, messages: [] };
  view.draft = DRAFT;
  loadProviders({});
  showChat();
});

describe('what it shows', () => {
  it.each([
    ['the chat’s model over the provider default', 'claude-3-haiku', 'claude-3-opus', 'claude-3-haiku'],
    ['the provider default for a chat without a model', undefined, 'claude-3-opus', 'claude-3-opus'],
    ['a provider default outside the catalog', undefined, 'claude-does-not-exist', 'claude-does-not-exist'],
    ['the CLI setting when neither names one', undefined, undefined, 'default'],
  ])('%s', (_name, model, defaultModel, expected) => {
    loadProviders({ claude: { defaultModel } });
    showChat({ model });
    const { result } = renderTuning();
    expect(result.current.adapter?.id).toBe('claude');
    expect(result.current.model?.id).toBe(expected);
    expect(result.current.draftMode).toBe(false);
  });

  it('keeps every field of an initialized draft when the provider settings say otherwise', () => {
    loadProviders({
      claude: {
        defaultModel: 'claude-3-haiku',
        defaultMode: 'yolo',
        defaultPlanMode: 'false',
        defaultEffort: 'low',
        defaultFast: 'false',
        defaultUltracode: 'true',
        defaultAdaptiveThinking: 'false',
      },
    });
    showDraft();
    const { result } = renderTuning();
    expect(result.current.providerDefaults?.defaultEffort).toBe('low');
    expect(result.current.draftMode).toBe(true);
    expect(result.current.chat).toMatchObject(DRAFT);
  });

  it('nothing, and writes nothing, until a chat is there', () => {
    const nothing = { chat: null, adapter: null, model: null };
    view.extras = { state: { chatId: CHAT_ID, chatConfig: null }, port: PORT };
    const { result, rerender } = renderTuning();
    expect(result.current).toMatchObject(nothing);
    view.extras = undefined;
    rerender();
    expect(result.current).toMatchObject(nothing);
    act(() => result.current.setEffort('high'));
    expect(setSessionOption).not.toHaveBeenCalled();
  });

  it('is disabled only while the thread runs', () => {
    const { result, rerender } = renderTuning();
    expect(result.current.disabled).toBe(false);
    view.thread = { ...view.thread, isRunning: true };
    rerender();
    expect(result.current.disabled).toBe(true);
  });
});

describe('where a control writes', () => {
  it.each<[string, (tuning: ComposerTuningHook) => void, Partial<DraftCfg>, [string, string | boolean]]>([
    ['setModel', (t) => t.setModel('claude-x'), { model: 'claude-x' }, ['model', 'claude-x']],
    ['setPermissionMode', (t) => t.setPermissionMode('yolo'), { permissionMode: 'yolo' }, ['mode', 'yolo']],
    ['setEffort', (t) => t.setEffort('high'), { effort: 'high' }, ['effort', 'high']],
    [
      'setFeature',
      (t) => t.setFeature('adaptiveThinking', true),
      { adaptiveThinking: true },
      ['adaptive_thinking', true],
    ],
  ])('%s sets the daemon chat’s ACP option, and before the first send only the draft', (_name, set, patch, option) => {
    const { result, rerender } = renderTuning();
    act(() => set(result.current));
    expect(setSessionOption).toHaveBeenCalledExactlyOnceWith('claude', CHAT_ID, ...option);
    expect(patchDraftConfig).not.toHaveBeenCalled();

    showDraft();
    rerender();
    act(() => set(result.current));
    expect(patchDraftConfig).toHaveBeenCalledExactlyOnceWith(LOCAL_ID, patch);
    expect(setSessionOption).toHaveBeenCalledOnce();
  });

  it.each([
    ['an adapter with no catalog', 'gemini', {}, 'default'],
    ['Codex, on its CLI setting rather than the catalog default', 'codex', {}, 'default'],
    ['the target’s configured model', 'codex', { codex: { defaultModel: 'gpt-6-sol' } }, 'gpt-6-sol'],
  ])('setAdapter replaces the model too: %s', async (_name, adapterId, providers, model) => {
    loadProviders(providers);
    showChat({ model: 'opus' });
    const { result } = renderTuning();
    await act(() => result.current.setAdapter(adapterId));
    expect(chats.setChatConfig).toHaveBeenCalledExactlyOnceWith(PORT, CHAT_ID, { adapterId, model });
    expect(setSessionOption).not.toHaveBeenCalled();
  });

  it('changes the tuning before the catalog is there, and logs a refusal', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const err = new Error('daemon unreachable');
    setSessionOption.mockRejectedValue(err);
    const { result } = renderTuning([]);
    act(() => result.current.setEffort('high'));
    await waitFor(() => expect(warn).toHaveBeenCalledWith('[composer/useComposerTuning] setEffort failed', { err }));
  });

  it('switchProvider switches the chat in place, and a refusal shows the daemon’s reason', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const description = 'Send or cancel queued messages before switching providers';
    chats.switchChatProvider.mockRejectedValue(new Error(description));
    const { result } = renderTuning();
    act(() => result.current.switchProvider({ adapterId: 'codex', model: 'gpt' }));
    expect(chats.switchChatProvider).toHaveBeenCalledExactlyOnceWith(PORT, CHAT_ID, {
      adapterId: 'codex',
      model: 'gpt',
    });
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Couldn’t switch the provider', { description }));
  });
});

describe('provider defaults', () => {
  it('an empty store is filled by one fetch; an adapter without a config has none', async () => {
    const claude = { defaultEffort: 'high', defaultUltracode: 'true' } as const;
    vi.mocked(getProviderSettings).mockResolvedValue({ claude });
    const { result } = renderHook(() => useProviderDefaults('claude'));
    expect(result.current).toBeUndefined();
    await waitFor(() => expect(result.current).toEqual(claude));
    expect(getProviderSettings).toHaveBeenCalledExactlyOnceWith(PORT);
    expect(renderHook(() => useProviderDefaults('nonexistent')).result.current).toBeUndefined();
  });

  it('a filled store is read at once and followed live, with no fetch', () => {
    loadProviders({ claude: { defaultEffort: 'high' } });
    const { result } = renderHook(() => useProviderDefaults('claude'));
    expect(result.current).toEqual({ defaultEffort: 'high' });
    act(() => useSettingsStore.getState().setProviderConfig('claude', { defaultEffort: 'low' }));
    expect(result.current).toEqual({ defaultEffort: 'low' });
    expect(getProviderSettings).not.toHaveBeenCalled();
  });

  it('a Codex chat that chose no effort inherits the CLI’s, kept while a turn boundary re-reads it', async () => {
    const effort = () => result.current.providerDefaults?.configuredEffort;
    const turn = (processState: Chat['processState'], worktreePath?: string) => {
      showChat({ adapterId: 'codex', processState, worktreePath });
      rerender();
    };
    showChat({ adapterId: 'codex' });
    vi.mocked(getCliDefaults).mockResolvedValue(cli('high'));
    const { result, rerender } = renderTuning();
    expect(effort()).toBe('unknown');
    await waitFor(() => expect(effort()).toBe('high'));
    expect(getCliDefaults).toHaveBeenLastCalledWith(PORT, 'codex', 'proj-1', CHAT_ID);

    vi.mocked(getCliDefaults).mockResolvedValue(cli('low'));
    turn('working');
    expect(effort()).toBe('high');
    await waitFor(() => expect(effort()).toBe('low'));

    vi.mocked(getCliDefaults).mockRejectedValueOnce(new Error('502'));
    turn('idle');
    await waitFor(() => expect(effort()).toBe('unknown'));
    turn('working');
    await waitFor(() => expect(effort()).toBe('low'));
    turn('working', '/elsewhere');
    expect(effort()).toBe('unknown');
    await waitFor(() => expect(effort()).toBe('low'));
  });

  it('an unsent Codex session inherits the effort and model of the folder picked for it', async () => {
    const draft = { projectId: 'proj-draft', adapterId: 'codex', model: 'default', boundProjectPath: '/src/api' };
    view.draft = draft;
    showDraft();
    const { rerender } = renderTuning();
    for (const worktreePath of [undefined, '/src/wt']) {
      view.draft = { ...draft, worktreePath };
      rerender();
      const call = [PORT, 'codex', 'proj-draft', { folder: worktreePath ?? '/src/api' }] as const;
      await waitFor(() => expect(getCliDefaults).toHaveBeenLastCalledWith(...call));
      await waitFor(() => expect(getEffectiveModel).toHaveBeenLastCalledWith(...call));
    }
  });

  it.each([
    ['chose one', { adapterId: 'codex', model: 'gpt-6-astra', effort: 'low' as const }, {}],
    ['has provider settings', { adapterId: 'codex' }, { codex: { defaultModel: 'm', defaultEffort: 'low' as const } }],
    ['runs on Claude', {}, {}],
  ])('does not read the Codex config when the chat %s', async (_name, chat, providers) => {
    loadProviders(providers);
    showChat(chat);
    const { result } = renderTuning();
    await act(async () => {});
    expect(getCliDefaults).not.toHaveBeenCalled();
    expect(result.current.providerDefaults?.configuredEffort).toBeUndefined();
  });

  it('a chat that set nothing shows the provider’s tuning, then the model’s', () => {
    const supportedEfforts = ['low' as const, 'high' as const, 'xhigh' as const];
    const model = { id: 'm', label: 'M', supportedEfforts, defaultEffort: 'low' as const, supportsUltracode: true };
    const effort = (provider?: Parameters<typeof displayEffort>[2]) =>
      displayEffort({ effort: null }, model, provider).value;
    expect(effort()).toBe('low');
    expect(effort({ defaultEffort: 'high' })).toBe('high');
    expect(effort({ defaultEffort: 'high', defaultUltracode: 'true' })).toBe('xhigh');
    expect(effectiveFeature({ ultracode: null }, { defaultUltracode: 'true' }, 'ultracode')).toBe(true);
  });
});
