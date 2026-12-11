import { describe, it, expect, vi, beforeEach } from 'vitest';
import { chat, mockedPatchChatConfig } from './composer-config-rig';
import { renderHook, act } from '@testing-library/react';
import { getChatSegments } from '../../../../lib/api';
import { switchProviderWithConfirm } from '../../../../lib/switch-provider';
import { useChatsStore } from '../../../../store/chats';
import { useAdaptersStore } from '../../../../store/adapters';
import { DRAFT_CHAT_ID } from '../../../../store/draft-session';
import { useComposerConfig } from '../useComposerConfig';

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
