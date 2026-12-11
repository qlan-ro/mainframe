import { describe, it, expect, beforeEach } from 'vitest';
import { chat, mockedPatchChatConfig, mockedPatchChatEffort } from './composer-config-rig';
import { renderHook, act } from '@testing-library/react';
import { useChatsStore } from '../../../../store/chats';
import { useAdaptersStore } from '../../../../store/adapters';
import { DRAFT_CHAT_ID, useDraftSessionStore } from '../../../../store/draft-session';
import { useComposerConfig } from '../useComposerConfig';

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
