// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';

const connectionListeners = vi.hoisted(() => [] as Array<(connected: boolean) => void>);

vi.mock('../../lib/acp/sessions', () => ({
  attachChatSession: vi.fn().mockResolvedValue(undefined),
  detachChatSession: vi.fn(),
  getChatSession: vi.fn(() => ({})),
  isAcpLinkUp: vi.fn(() => true),
}));

vi.mock('../../lib/daemon-client', () => ({
  daemonClient: {
    resumeChat: vi.fn(),
    resumeChatForViewing: vi.fn().mockResolvedValue(undefined),
    onConnectionChange: vi.fn((fn: (connected: boolean) => void) => {
      connectionListeners.push(fn);
      return () => {};
    }),
  },
}));

vi.mock('../../lib/daemon-support', () => ({
  supportsTranscriptReady: vi.fn().mockResolvedValue(false),
}));

vi.mock('../../lib/api', () => ({
  interruptChat: vi.fn().mockResolvedValue(undefined),
}));

import { attachChatSession, isAcpLinkUp } from '../../lib/acp/sessions';
import { daemonClient } from '../../lib/daemon-client';
import { supportsTranscriptReady } from '../../lib/daemon-support';
import { TRANSCRIPT_WAIT_MS, TRANSIENT_GRACE_MS } from '../../lib/chat-load';
import { useChatsStore, emptyChatsState } from '../../store/chats';
import { usePendingSendsStore } from '../../store/pending-sends';
import { CHAT } from './chat-session-fixtures';
import { useChatSession } from '../useChatSession';

const attach = vi.mocked(attachChatSession);
const warmForViewing = vi.mocked(daemonClient.resumeChatForViewing);

function deferred() {
  let resolve!: () => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<void>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

function reconnect() {
  act(() => connectionListeners.forEach((fn) => fn(true)));
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  connectionListeners.length = 0;
  usePendingSendsStore.setState({ byChat: new Map() });
  useChatsStore.setState({ ...emptyChatsState(), chats: [CHAT] });
  vi.mocked(supportsTranscriptReady).mockResolvedValue(false);
  warmForViewing.mockResolvedValue(undefined);
  attach.mockResolvedValue(undefined);
  vi.mocked(isAcpLinkUp).mockReturnValue(true);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('opening a chat on a daemon with transcript readiness', () => {
  beforeEach(() => vi.mocked(supportsTranscriptReady).mockResolvedValue(true));

  it('holds the attach until the daemon has restored the transcript', async () => {
    const warm = deferred();
    warmForViewing.mockReturnValue(warm.promise);

    renderHook(() => useChatSession('chat-1'));
    await waitFor(() => expect(warmForViewing).toHaveBeenCalledWith('chat-1'));
    await act(async () => {});
    expect(attach).not.toHaveBeenCalled();

    await act(async () => warm.resolve());

    await waitFor(() => expect(attach).toHaveBeenCalledWith('chat-1', 'claude'));
    expect(daemonClient.resumeChat).not.toHaveBeenCalled();
  });

  it('still attaches when the readiness request fails', async () => {
    warmForViewing.mockRejectedValue(new Error('HTTP 404'));

    renderHook(() => useChatSession('chat-1'));

    await waitFor(() => expect(attach).toHaveBeenCalledTimes(1));
  });

  it('attaches anyway when the readiness request stalls past the deadline', async () => {
    vi.useFakeTimers();
    warmForViewing.mockReturnValue(new Promise<void>(() => {}));

    renderHook(() => useChatSession('chat-1'));
    await act(async () => vi.advanceTimersByTimeAsync(TRANSCRIPT_WAIT_MS - 1));
    expect(attach).not.toHaveBeenCalled();

    await act(async () => vi.advanceTimersByTimeAsync(1));

    expect(attach).toHaveBeenCalledTimes(1);
  });

  it('does not wait again when the connection comes back', async () => {
    renderHook(() => useChatSession('chat-1'));
    await waitFor(() => expect(attach).toHaveBeenCalledTimes(1));

    reconnect();

    await waitFor(() => expect(attach).toHaveBeenCalledTimes(2));
    expect(warmForViewing).toHaveBeenCalledTimes(1);
  });
});

describe('opening a chat on an older daemon without readiness', () => {
  it('warms in the background and attaches without waiting for the warm-up', async () => {
    // An older daemon holds the resume response for the whole CLI restart: nothing may wait on it.
    vi.mocked(daemonClient.resumeChat).mockReturnValue(undefined);

    renderHook(() => useChatSession('chat-1'));

    await waitFor(() => expect(attach).toHaveBeenCalledWith('chat-1', 'claude'));
    expect(daemonClient.resumeChat).toHaveBeenCalledWith('chat-1');
    expect(warmForViewing).not.toHaveBeenCalled();
  });

  it('treats a failed capability probe the same way', async () => {
    vi.mocked(supportsTranscriptReady).mockRejectedValue(new Error('offline'));

    renderHook(() => useChatSession('chat-1'));

    await waitFor(() => expect(attach).toHaveBeenCalledTimes(1));
    expect(daemonClient.resumeChat).toHaveBeenCalledWith('chat-1');
    expect(warmForViewing).not.toHaveBeenCalled();
  });
});

describe('a chat that fails to load', () => {
  it('shows the reason instead of the spinner', async () => {
    attach.mockRejectedValue(new Error('replay aborted'));

    const { result } = renderHook(() => useChatSession('chat-1'));

    await waitFor(() =>
      expect(result.current.loadError).toBe('The server stopped sending this chat before it finished.'),
    );
    expect(result.current.messagesLoading).toBe(false);
  });

  it('words a JSON-RPC error object by its message', async () => {
    attach.mockRejectedValue({ code: -32002, message: 'session unavailable: Chat chat-1 not running' });

    const { result } = renderHook(() => useChatSession('chat-1'));

    await waitFor(() => expect(result.current.loadError).toBe('session unavailable: Chat chat-1 not running'));
  });

  it('keeps the spinner while the first attach is still running', async () => {
    attach.mockReturnValue(new Promise<void>(() => {}));

    const { result } = renderHook(() => useChatSession('chat-1'));
    await act(async () => {});

    expect(result.current.loadError).toBeNull();
    expect(result.current.messagesLoading).toBe(true);
  });

  it('retries from the start: warms again, attaches again, and clears the error on success', async () => {
    attach.mockRejectedValueOnce(new Error('replay aborted'));
    const { result } = renderHook(() => useChatSession('chat-1'));
    await waitFor(() => expect(result.current.loadError).not.toBeNull());
    expect(daemonClient.resumeChat).toHaveBeenCalledTimes(1);

    act(() => result.current.retryLoad());

    await waitFor(() => expect(result.current.loadError).toBeNull());
    expect(attach).toHaveBeenCalledTimes(2);
    expect(daemonClient.resumeChat).toHaveBeenCalledTimes(2);
  });

  it('returns to the spinner while a retry is running, and to the error if it fails again', async () => {
    const second = deferred();
    attach.mockRejectedValueOnce(new Error('replay aborted')).mockReturnValueOnce(second.promise);
    const { result } = renderHook(() => useChatSession('chat-1'));
    await waitFor(() => expect(result.current.loadError).not.toBeNull());

    act(() => result.current.retryLoad());
    expect(result.current.loadError).toBeNull();
    expect(result.current.messagesLoading).toBe(true);

    await act(async () => second.reject(new Error('replay rejected')));
    await waitFor(() => expect(result.current.loadError).toBe('The server refused to open this chat.'));
  });

  it('clears the error when the connection comes back and the attach succeeds', async () => {
    attach.mockRejectedValueOnce(new Error('replay aborted'));
    const { result } = renderHook(() => useChatSession('chat-1'));
    await waitFor(() => expect(result.current.loadError).not.toBeNull());

    reconnect();

    await waitFor(() => expect(result.current.loadError).toBeNull());
    expect(attach).toHaveBeenCalledTimes(2);
  });

  it('keeps the error while the reconnect attach is still failing', async () => {
    attach.mockRejectedValue(new Error('replay aborted'));
    const { result } = renderHook(() => useChatSession('chat-1'));
    await waitFor(() => expect(result.current.loadError).not.toBeNull());

    reconnect();
    await act(async () => {});

    expect(result.current.loadError).not.toBeNull();
  });

  it('clears the error when a resync replays the transcript on its own', async () => {
    attach.mockRejectedValue(new Error('replay aborted'));
    const { result } = renderHook(() => useChatSession('chat-1'));
    await waitFor(() => expect(result.current.loadError).not.toBeNull());

    act(() => useChatsStore.getState().markHistoryLoaded('chat-1'));

    expect(result.current.loadError).toBeNull();
    expect(result.current.messagesLoading).toBe(false);
  });

  it('does not show an error over a transcript that is already on screen', async () => {
    useChatsStore
      .getState()
      .setMessages('chat-1', [{ id: 'm1', role: 'user', content: [{ type: 'text', text: 'hi' }] } as never]);
    attach.mockRejectedValue(new Error('replay aborted'));

    const { result } = renderHook(() => useChatSession('chat-1'));
    await waitFor(() => expect(attach).toHaveBeenCalledTimes(1));
    await act(async () => {});

    expect(result.current.loadError).toBeNull();
  });

  it('ignores a failure that lands after the chat screen closed', async () => {
    const pending = deferred();
    attach.mockReturnValue(pending.promise);
    const { result, unmount } = renderHook(() => useChatSession('chat-1'));
    await act(async () => {});
    unmount();

    await act(async () => pending.reject(new Error('replay aborted')));

    expect(result.current.loadError).toBeNull();
  });
});

describe('a transient failure during a normal reconnect', () => {
  it('shows no error when the connection recovers within the grace period', async () => {
    vi.useFakeTimers();
    vi.mocked(isAcpLinkUp).mockReturnValue(false);
    attach.mockRejectedValueOnce(new Error('acp connection closed before opening'));
    const { result } = renderHook(() => useChatSession('chat-1'));
    await act(async () => vi.advanceTimersByTimeAsync(TRANSIENT_GRACE_MS - 1000));
    expect(result.current.loadError).toBeNull();
    expect(result.current.messagesLoading).toBe(true);

    vi.mocked(isAcpLinkUp).mockReturnValue(true);
    reconnect();
    await act(async () => vi.advanceTimersByTimeAsync(TRANSIENT_GRACE_MS * 2));

    expect(result.current.loadError).toBeNull();
  });

  it('treats a replay cancelled by a gap as transient even with the link up', async () => {
    vi.useFakeTimers();
    attach.mockRejectedValueOnce(new Error('replay cancelled'));
    const { result } = renderHook(() => useChatSession('chat-1'));
    await act(async () => vi.advanceTimersByTimeAsync(1000));

    expect(result.current.loadError).toBeNull();
  });

  it('shows the error once nothing has loaded after the grace period', async () => {
    vi.useFakeTimers();
    vi.mocked(isAcpLinkUp).mockReturnValue(false);
    attach.mockRejectedValue(new Error('acp connection closed before opening'));
    const { result } = renderHook(() => useChatSession('chat-1'));
    await act(async () => vi.advanceTimersByTimeAsync(TRANSIENT_GRACE_MS - 1));
    expect(result.current.loadError).toBeNull();

    await act(async () => vi.advanceTimersByTimeAsync(1));

    expect(result.current.loadError).toBe('The connection to the server was lost.');
  });

  it('shows no error when a resync replays the transcript during the grace period', async () => {
    vi.useFakeTimers();
    attach.mockRejectedValueOnce(new Error('replay disconnected'));
    const { result } = renderHook(() => useChatSession('chat-1'));
    await act(async () => vi.advanceTimersByTimeAsync(1000));

    act(() => useChatsStore.getState().markHistoryLoaded('chat-1'));
    await act(async () => vi.advanceTimersByTimeAsync(TRANSIENT_GRACE_MS * 2));

    expect(result.current.loadError).toBeNull();
  });
});
