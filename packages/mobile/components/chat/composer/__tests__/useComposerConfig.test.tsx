import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import type { Chat, ProviderConfig } from '@qlan-ro/mainframe-types';

vi.mock('../../../../lib/api', () => ({
  getChatSegments: vi.fn().mockRejectedValue(new Error('HTTP 404')),
  getCliDefaults: vi.fn(),
  switchChatProvider: vi.fn(),
}));

vi.mock('../../../../lib/switch-provider', () => ({ switchProviderWithConfirm: vi.fn().mockResolvedValue(undefined) }));

vi.mock('../config-api', () => ({
  patchChatConfig: vi.fn().mockResolvedValue(undefined),
  patchChatEffort: vi.fn().mockResolvedValue(undefined),
  patchChatTuning: vi.fn().mockResolvedValue(undefined),
}));

import { patchChatConfig, patchChatEffort, patchChatTuning } from '../config-api';
import { getChatSegments, getCliDefaults } from '../../../../lib/api';
import { switchProviderWithConfirm } from '../../../../lib/switch-provider';
import { useChatsStore } from '../../../../store/chats';
import { useAdaptersStore, type ComposerAdapter } from '../../../../store/adapters';
import { useProviderSettingsStore } from '../../../../store/provider-settings';
import { DRAFT_CHAT_ID, useDraftSessionStore } from '../../../../store/draft-session';
import type { CatalogModel } from '../config-data';
import { useComposerConfig } from '../useComposerConfig';

const chat: Chat = {
  id: 'chat-1',
  adapterId: 'claude',
  projectId: 'proj-1',
  temporary: false,
  noProject: false,
  status: 'active',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  totalCost: 0,
  totalTokensInput: 0,
  totalTokensOutput: 0,
  lastContextTokensInput: 0,
};

const mockedPatchChatConfig = vi.mocked(patchChatConfig);
const mockedPatchChatEffort = vi.mocked(patchChatEffort);
const mockedPatchChatTuning = vi.mocked(patchChatTuning);

beforeEach(() => {
  mockedPatchChatConfig.mockClear();
  mockedPatchChatEffort.mockClear();
  mockedPatchChatTuning.mockClear();
  useChatsStore.setState({ chats: [chat], processes: new Map() });
  useAdaptersStore.setState({ adapters: [] });
});

it('shows the reported mode and keeps Auto as the request when the snapshot changes', () => {
  const requested = { ...chat, permissionMode: 'auto' as const };
  useChatsStore.setState({ chats: [requested] });
  const { result } = renderHook(() => useComposerConfig('chat-1'));

  act(() => useChatsStore.getState().applyChatSnapshot({ ...requested, effectivePermissionMode: 'default' }));
  expect(result.current.effectivePermissionLabel).toBe('Interactive');
  expect(result.current.requestedPermissionLabel).toBe('Auto');
  expect(result.current.permissionMode).toBe('auto');

  act(() => useChatsStore.getState().applyChatSnapshot(requested));
  expect(result.current.effectivePermissionLabel).toBeUndefined();
  expect(result.current.permissionMode).toBe('auto');
});

describe('a Codex chat that leaves its model or effort to the CLI', () => {
  const small = { id: 'small', label: 'Small', isDefault: true, supportedEfforts: ['low', 'medium'], defaultEffort: 'medium' }; // prettier-ignore
  const big = { id: 'big', label: 'Big', supportedEfforts: ['low', 'xhigh'], defaultEffort: 'low' };
  const show = (fields: Partial<Chat>) =>
    act(() => useChatsStore.setState({ chats: [{ ...chat, adapterId: 'codex', ...fields }] }));
  const settle = () => act(async () => {});

  beforeEach(() => {
    vi.mocked(getCliDefaults).mockReset();
    useProviderSettingsStore.setState({ settings: {} });
    useAdaptersStore.setState({
      adapters: [{ id: 'codex', name: 'Codex', models: [small, big] }] as unknown as ComposerAdapter[],
    });
  });

  it.each([
    ['inherits both', {}, { model: 'big', effort: 'xhigh' }, 'Big', 'Extra-high'],
    [
      'chose an effort only the CLI’s model supports',
      { effort: 'xhigh' },
      { model: 'big', effort: null },
      'Big',
      'Extra-high',
    ],
    ['chose the model', { model: 'small' }, { model: 'big', effort: 'low' }, 'Small', 'Low'],
    ['runs a model outside the catalog', {}, { model: 'private', effort: 'high' }, 'private', null],
  ] as const)('%s', async (_name, fields, cli, modelLabel, effortLabel) => {
    vi.mocked(getCliDefaults).mockResolvedValue(cli);
    show(fields);
    const { result } = renderHook(() => useComposerConfig('chat-1'));
    expect(result.current.effortLabel).toBeNull();
    await settle();
    expect(result.current.modelLabel).toBe(modelLabel);
    expect(result.current.effortLabel).toBe(effortLabel);
    expect(getCliDefaults).toHaveBeenCalledWith('codex', 'proj-1', 'chat-1');
  });

  it('keeps what a live session runs at when the settings change, until it stops', async () => {
    const provider = (config: ProviderConfig) =>
      act(() => useProviderSettingsStore.setState({ settings: { codex: config } }));
    const labels = () => [result.current.modelLabel, result.current.effortLabel];
    vi.mocked(getCliDefaults).mockResolvedValue({ model: 'big', effort: 'xhigh' });
    show({ sessionEffort: 'xhigh' });
    const { result } = renderHook(() => useComposerConfig('chat-1'));
    await settle();
    expect(labels()).toEqual(['Big', 'Extra-high']);

    provider({ defaultModel: 'small', defaultEffort: 'low' });
    await settle();
    expect(labels()).toEqual(['Big', 'Extra-high']);
    expect(result.current.effortForModel(small as CatalogModel)?.value).toBe('low');

    act(() => useChatsStore.getState().applyChatSnapshot({ ...chat, adapterId: 'codex' }));
    expect(labels()).toEqual(['Small', 'Low']);
  });

  it.each([
    ['an effort it knows, while its model cannot be read', 'high', new Error('502'), 'High'],
    ['no effort while it cannot tell, whatever the settings say', null, { model: 'big', effort: null }, null],
  ] as const)('shows for a live session %s', async (_name, sessionEffort, cli, label) => {
    if (cli instanceof Error) vi.mocked(getCliDefaults).mockRejectedValue(cli);
    else vi.mocked(getCliDefaults).mockResolvedValue(cli);
    show({ sessionEffort });
    const { result } = renderHook(() => useComposerConfig('chat-1'));
    await settle();
    expect(result.current.effortLabel).toBe(label);
  });

  it('re-reads at each turn boundary: keeps the label meanwhile, drops it on a failure, then recovers', async () => {
    vi.mocked(getCliDefaults).mockResolvedValueOnce({ model: 'big', effort: 'xhigh' });
    show({});
    const { result } = renderHook(() => useComposerConfig('chat-1'));
    await settle();

    let fail!: (error: Error) => void;
    vi.mocked(getCliDefaults).mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
    show({ processState: 'working' });
    expect(result.current.effortLabel).toBe('Extra-high');
    await act(async () => fail(new Error('502')));
    expect(result.current.effortLabel).toBeNull();

    vi.mocked(getCliDefaults).mockResolvedValueOnce({ model: 'big', effort: 'low' });
    show({ processState: 'idle' });
    await settle();
    expect(result.current.effortLabel).toBe('Low');
  });
});

describe('useComposerConfig', () => {
  it('sends exactly the adapterId and model fields to patchChatConfig on setModel', () => {
    const { result } = renderHook(() => useComposerConfig('chat-1'));

    act(() => {
      result.current.setModel('openai', 'gpt-5.5');
    });

    expect(mockedPatchChatConfig).toHaveBeenCalledTimes(1);
    expect(mockedPatchChatConfig).toHaveBeenCalledWith('chat-1', { adapterId: 'openai', model: 'gpt-5.5' });
  });

  it('updates the chat store optimistically with the new adapter and model', () => {
    const { result, rerender } = renderHook(() => useComposerConfig('chat-1'));

    act(() => {
      result.current.setModel('openai', 'gpt-5.5');
    });
    rerender();

    expect(useChatsStore.getState().chats[0]).toMatchObject({ adapterId: 'openai', model: 'gpt-5.5' });
  });

  it('sends exactly the effort field to patchChatEffort on setEffort', () => {
    const { result } = renderHook(() => useComposerConfig('chat-1'));

    act(() => {
      result.current.setEffort('high');
    });

    expect(mockedPatchChatEffort).toHaveBeenCalledTimes(1);
    expect(mockedPatchChatEffort).toHaveBeenCalledWith('chat-1', 'high');
  });

  it('sends exactly the permissionMode field to patchChatConfig on setPermission', () => {
    const { result } = renderHook(() => useComposerConfig('chat-1'));

    act(() => {
      result.current.setPermission('yolo');
    });

    expect(mockedPatchChatConfig).toHaveBeenCalledTimes(1);
    expect(mockedPatchChatConfig).toHaveBeenCalledWith('chat-1', { permissionMode: 'yolo' });
  });

  it('sends exactly the planMode field to patchChatConfig on togglePlan', () => {
    const { result } = renderHook(() => useComposerConfig('chat-1'));

    act(() => {
      result.current.togglePlan();
    });

    expect(mockedPatchChatConfig).toHaveBeenCalledTimes(1);
    expect(mockedPatchChatConfig).toHaveBeenCalledWith('chat-1', { planMode: true });
  });

  it('reverts the optimistic update when the daemon patch rejects', async () => {
    mockedPatchChatConfig.mockRejectedValueOnce(new Error('network error'));
    const { result, rerender } = renderHook(() => useComposerConfig('chat-1'));

    await act(async () => {
      result.current.setModel('openai', 'gpt-5.5');
      await Promise.resolve();
      await Promise.resolve();
    });
    rerender();

    expect(useChatsStore.getState().chats[0]).toMatchObject({ adapterId: 'claude', model: undefined });
  });

  it('resolves the inherited-default adapter and model ids so the sheet can highlight the right row when chat.adapterId is unset', () => {
    useChatsStore.setState({
      chats: [{ ...chat, adapterId: undefined as unknown as string, model: undefined }],
      processes: new Map(),
    });
    useAdaptersStore.setState({
      adapters: [
        // Daemon adapter entries carry `models`, which buildProviders reads; the store's AdapterInfo type is narrower.
        {
          id: 'codex',
          name: 'Codex',
          available: true,
          models: [{ id: 'gpt-5.5', label: 'GPT-5.5', isDefault: true, supportedEfforts: ['medium'] }],
        } as unknown as { id: string; name: string; available: boolean },
      ],
    });

    const { result } = renderHook(() => useComposerConfig('chat-1'));

    expect(result.current.resolvedAdapterId).toBe('codex');
    expect(result.current.resolvedModelId).toBe('gpt-5.5');
  });
});

describe('useComposerConfig providerLocked', () => {
  it('is false for a fresh chat with no messages and zero tokens', () => {
    const { result } = renderHook(() => useComposerConfig('chat-1'));

    expect(result.current.providerLocked).toBe(false);
  });

  it('becomes true once the chat has a message', () => {
    const { result, rerender } = renderHook(
      ({ hasMessages }) => useComposerConfig('chat-1', { queuedCount: 0, running: false, hasMessages }),
      { initialProps: { hasMessages: false } },
    );
    rerender({ hasMessages: true });

    expect(result.current.providerLocked).toBe(true);
  });

  it('is true when the chat has spent tokens even with no messages loaded', () => {
    useChatsStore.setState({
      chats: [{ ...chat, totalTokensInput: 5 }],
      processes: new Map(),
    });

    const { result } = renderHook(() => useComposerConfig('chat-1'));

    expect(result.current.providerLocked).toBe(true);
  });
});

describe('useComposerConfig setProvider', () => {
  beforeEach(() => {
    useAdaptersStore.setState({
      adapters: [
        {
          id: 'claude',
          name: 'Claude',
          available: true,
          models: [{ id: 'sonnet', label: 'Sonnet', isDefault: true, supportedEfforts: ['medium'] }],
        },
        {
          id: 'openai',
          name: 'OpenAI',
          available: true,
          models: [
            { id: 'gpt-5', label: 'GPT-5', supportedEfforts: ['medium'] },
            { id: 'gpt-5.5', label: 'GPT-5.5', isDefault: true, supportedEfforts: ['medium'] },
          ],
        },
      ] as unknown as { id: string; name: string; available: boolean }[],
    });
  });

  it('switches to the target provider default model', () => {
    const { result } = renderHook(() => useComposerConfig('chat-1'));

    act(() => {
      result.current.setProvider('openai');
    });

    expect(mockedPatchChatConfig).toHaveBeenCalledTimes(1);
    expect(mockedPatchChatConfig).toHaveBeenCalledWith('chat-1', { adapterId: 'openai', model: 'gpt-5.5' });
  });

  it('does nothing when the target is already the active provider', () => {
    const { result } = renderHook(() => useComposerConfig('chat-1'));

    act(() => {
      result.current.setProvider('claude');
    });

    expect(mockedPatchChatConfig).not.toHaveBeenCalled();
  });
});

describe('useComposerConfig on a draft session', () => {
  beforeEach(() => {
    useDraftSessionStore.setState({ projectId: 'proj-1', config: { adapterId: 'claude' } });
  });

  it('setModel writes to the draft store and never calls the daemon patch', () => {
    const { result } = renderHook(() => useComposerConfig(DRAFT_CHAT_ID));

    act(() => {
      result.current.setModel('openai', 'gpt-5.5');
    });

    expect(mockedPatchChatConfig).not.toHaveBeenCalled();
    expect(useDraftSessionStore.getState().config).toMatchObject({ adapterId: 'openai', model: 'gpt-5.5' });
  });

  it('providerLocked is false even after the draft store is initialised', () => {
    const { result } = renderHook(() => useComposerConfig(DRAFT_CHAT_ID));

    expect(result.current.providerLocked).toBe(false);
  });
});

describe('useComposerConfig switching provider in place', () => {
  const adapters = [
    {
      id: 'claude',
      name: 'Claude',
      available: true,
      models: [{ id: 'sonnet', label: 'Sonnet', supportedEfforts: [] }],
    },
    {
      id: 'codex',
      name: 'Codex',
      available: true,
      models: [{ id: 'gpt-5.5', label: 'GPT-5.5', supportedEfforts: [] }],
    },
  ] as unknown as { id: string; name: string; available: boolean }[];

  beforeEach(() => {
    vi.mocked(getChatSegments).mockReset();
    vi.mocked(switchProviderWithConfirm).mockClear();
    useAdaptersStore.setState({ adapters });
    useChatsStore.setState({ chats: [chat] });
  });

  it('keeps the provider locked while the daemon has not shown it supports switching', async () => {
    vi.mocked(getChatSegments).mockRejectedValue(new Error('HTTP 404'));

    const { result } = renderHook(() =>
      useComposerConfig('chat-1', { queuedCount: 0, running: false, hasMessages: true }),
    );
    await act(async () => {});

    expect(result.current.providerLocked).toBe(true);
    expect(result.current.providerSwitchable).toBe(false);
  });

  it('opens the provider tabs once the segments route answers', async () => {
    vi.mocked(getChatSegments).mockResolvedValue([]);

    const { result } = renderHook(() =>
      useComposerConfig('chat-1', { queuedCount: 0, running: false, hasMessages: true }),
    );
    await act(async () => {});

    expect(result.current.providerLocked).toBe(false);
    expect(result.current.providerSwitchable).toBe(true);
    expect(result.current.providerLockNote).toBeNull();
  });

  it('does not probe a fresh chat or a draft', async () => {
    renderHook(() => useComposerConfig('chat-1'));
    renderHook(() => useComposerConfig(DRAFT_CHAT_ID));
    await act(async () => {});

    expect(getChatSegments).not.toHaveBeenCalled();
  });

  it('locks the tabs with the reason while a turn is running', async () => {
    vi.mocked(getChatSegments).mockResolvedValue([]);

    const { result } = renderHook(() =>
      useComposerConfig('chat-1', { queuedCount: 0, running: true, hasMessages: true }),
    );
    await act(async () => {});

    expect(result.current.providerLocked).toBe(true);
    expect(result.current.providerSwitchable).toBe(false);
    expect(result.current.providerLockNote).toBe('Wait for the current turn to finish or interrupt it');
  });

  it('hands a switch to the confirm flow with provider display names', async () => {
    vi.mocked(getChatSegments).mockResolvedValue([]);
    const { result } = renderHook(() =>
      useComposerConfig('chat-1', { queuedCount: 0, running: false, hasMessages: true }),
    );
    await act(async () => {});

    act(() => result.current.switchProvider('codex', 'gpt-5.5'));

    expect(switchProviderWithConfirm).toHaveBeenCalledWith({
      chatId: 'chat-1',
      fromName: 'Claude',
      toAdapterId: 'codex',
      toName: 'Codex',
      model: 'gpt-5.5',
    });
  });
});
