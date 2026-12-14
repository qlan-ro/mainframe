import { describe, it, expect, beforeEach, vi } from 'vitest';
import { chat, mockedPatchChatConfig, mockedSetChatOption } from './composer-config-rig';
import { render, screen, renderHook, act } from '@testing-library/react';
import { useChatsStore } from '../../../../store/chats';
import { useAdaptersStore } from '../../../../store/adapters';
import { DRAFT_CHAT_ID, useDraftSessionStore } from '../../../../store/draft-session';
import { PermissionSheetBody } from '../PermissionSheet';
import { useComposerConfig } from '../useComposerConfig';

vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));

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

describe('useComposerConfig', () => {
  it('moves the chat to another provider over REST, with exactly the adapterId and model', () => {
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

  it.each<[string, (config: ReturnType<typeof useComposerConfig>) => void, string, unknown]>([
    ['setModel on its own provider', (c) => c.setModel('claude', 'claude-fixture'), 'model', 'claude-fixture'],
    ['setEffort', (c) => c.setEffort('high'), 'effort', 'high'],
    ['setPermission', (c) => c.setPermission('yolo'), 'mode', 'yolo'],
    ['togglePlan', (c) => c.togglePlan(), 'plan', true],
    ['setFeature', (c) => c.setFeature('adaptiveThinking', true), 'adaptive_thinking', true],
  ])('%s sets one ACP option of the chat and nothing over REST', (_name, set, configId, value) => {
    const { result } = renderHook(() => useComposerConfig('chat-1'));

    act(() => set(result.current));

    expect(mockedSetChatOption).toHaveBeenCalledExactlyOnceWith(chat, configId, value);
    expect(mockedPatchChatConfig).not.toHaveBeenCalled();
  });

  it('puts the effort back when the session refuses it', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    useChatsStore.setState({ chats: [{ ...chat, effort: 'low' }] });
    mockedSetChatOption.mockRejectedValueOnce(
      Object.assign(new Error('high is not a value of effort'), { code: -32602 }),
    );
    const { result } = renderHook(() => useComposerConfig('chat-1'));

    await act(async () => result.current.setEffort('high'));

    await vi.waitFor(() => expect(useChatsStore.getState().chats[0]?.effort).toBe('low'));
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

describe('useComposerConfig on a draft session', () => {
  beforeEach(() => {
    useDraftSessionStore.setState({ projectId: 'proj-1', config: { adapterId: 'claude' } });
  });

  it('drops Unattended before sending a draft switched to Antigravity', () => {
    useAdaptersStore.setState({
      adapters: [
        {
          id: 'agy',
          name: 'Google Antigravity',
          models: [{ id: 'neon', label: 'Neon' }],
          capabilities: { planMode: true, autoMode: true, noUnattended: true },
        },
      ],
    });
    useDraftSessionStore.getState().update({ permissionMode: 'yolo' });
    const { result } = renderHook(() => useComposerConfig(DRAFT_CHAT_ID));
    act(() => result.current.setModel('agy', 'neon'));
    expect(useDraftSessionStore.getState().config).toMatchObject({ adapterId: 'agy', permissionMode: 'default' });
    render(<PermissionSheetBody config={result.current} />);
    expect(screen.queryByText('Unattended')).toBeNull();
    expect(screen.getByText('Auto')).toBeTruthy();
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
