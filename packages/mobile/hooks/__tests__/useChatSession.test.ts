// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { DRAFT_CHAT_ID } from '../../store/draft-session';

const fakeSession = vi.hoisted(() => ({
  prompt: vi.fn().mockResolvedValue({ queued: false }),
  cancel: vi.fn(),
  answerGate: vi.fn(),
}));

const connectionListeners = vi.hoisted(() => [] as Array<(connected: boolean) => void>);

vi.mock('../../lib/acp/sessions', () => ({
  attachChatSession: vi.fn().mockResolvedValue(undefined),
  detachChatSession: vi.fn(),
  getChatSession: vi.fn(() => fakeSession),
  isAcpLinkUp: vi.fn(() => true),
}));

vi.mock('../../lib/daemon-support', () => ({
  supportsTranscriptReady: vi.fn().mockResolvedValue(false),
}));

vi.mock('../../lib/daemon-client', () => ({
  daemonClient: {
    resumeChat: vi.fn(),
    onConnectionChange: vi.fn((fn: (connected: boolean) => void) => {
      connectionListeners.push(fn);
      return () => {};
    }),
  },
}));

vi.mock('../../lib/api', () => ({
  uploadAttachments: vi.fn().mockResolvedValue([{ id: 'att-1' }]),
  addMention: vi.fn().mockResolvedValue(undefined),
  interruptChat: vi.fn().mockResolvedValue(undefined),
}));

import { attachChatSession, detachChatSession } from '../../lib/acp/sessions';
import { daemonClient } from '../../lib/daemon-client';
import { uploadAttachments, addMention, interruptChat } from '../../lib/api';
import { useChatsStore, emptyChatsState } from '../../store/chats';
import { usePendingSendsStore } from '../../store/pending-sends';
import { CHAT, GATE, OPTIONS } from './chat-session-fixtures';
import { sendChatMessage } from '../../lib/send-message';
import { useChatInterrupt, useChatSession } from '../useChatSession';

function seed(overrides: Partial<ReturnType<typeof emptyChatsState>> = {}) {
  useChatsStore.setState({ ...emptyChatsState(), chats: [CHAT], ...overrides });
}

beforeEach(() => {
  vi.clearAllMocks();
  connectionListeners.length = 0;
  usePendingSendsStore.setState({ byChat: new Map() });
  seed();
});

describe('useChatSession attach lifecycle', () => {
  it('resumes the CLI and attaches the facade session for the chat adapter on mount', async () => {
    renderHook(() => useChatSession('chat-1'));

    await waitFor(() => expect(attachChatSession).toHaveBeenCalledTimes(1));
    expect(daemonClient.resumeChat).toHaveBeenCalledWith('chat-1');
    expect(attachChatSession).toHaveBeenCalledWith('chat-1', 'claude');
  });

  it('re-attaches when the side-band connection comes back up', async () => {
    renderHook(() => useChatSession('chat-1'));
    await waitFor(() => expect(attachChatSession).toHaveBeenCalledTimes(1));

    act(() => connectionListeners.forEach((fn) => fn(true)));

    await waitFor(() => expect(attachChatSession).toHaveBeenCalledTimes(2));
    expect(attachChatSession).toHaveBeenNthCalledWith(2, 'chat-1', 'claude');
  });

  it('does not re-attach when the side-band connection drops', async () => {
    renderHook(() => useChatSession('chat-1'));
    await waitFor(() => expect(attachChatSession).toHaveBeenCalledTimes(1));

    act(() => connectionListeners.forEach((fn) => fn(false)));

    expect(attachChatSession).toHaveBeenCalledTimes(1);
  });

  it('detaches the facade session on unmount', async () => {
    const { unmount } = renderHook(() => useChatSession('chat-1'));
    await waitFor(() => expect(attachChatSession).toHaveBeenCalledTimes(1));

    unmount();

    expect(detachChatSession).toHaveBeenCalledWith('chat-1');
  });

  it('attaches nothing for a draft chat', async () => {
    renderHook(() => useChatSession(DRAFT_CHAT_ID));
    await act(async () => {});

    expect(attachChatSession).not.toHaveBeenCalled();
    expect(daemonClient.resumeChat).not.toHaveBeenCalled();
  });

  it('attaches nothing while the chat adapter is still unknown', async () => {
    useChatsStore.setState(emptyChatsState());

    renderHook(() => useChatSession('chat-1'));
    await act(async () => {});

    expect(attachChatSession).not.toHaveBeenCalled();
  });
});

describe('sendChatMessage', () => {
  it('prompts the session with the text and an empty send meta', async () => {
    await act(async () => {
      await sendChatMessage('chat-1', 'hello world');
    });

    expect(fakeSession.prompt).toHaveBeenCalledTimes(1);
    expect(fakeSession.prompt).toHaveBeenCalledWith('hello world', {});
  });

  it('shows the sent message with its images before the daemon echoes it', async () => {
    const { result } = renderHook(() => useChatSession('chat-1'));

    await act(async () => {
      await sendChatMessage('chat-1', 'look at this', [
        { uri: 'file://x.png', base64: 'AAA', mediaType: 'image/png', name: 'x.png' },
      ]);
    });

    expect(result.current.messages).toHaveLength(1);
    expect(result.current.messages[0]).toMatchObject({
      type: 'user',
      content: [
        { type: 'text', text: 'look at this' },
        { type: 'image', mediaType: 'image/png', data: 'AAA' },
      ],
    });
  });

  it('swaps the optimistic message for the echo without duplicating it', async () => {
    const { result } = renderHook(() => useChatSession('chat-1'));
    await act(async () => {
      await sendChatMessage('chat-1', 'hello world');
    });

    act(() =>
      useChatsStore.getState().setMessages('chat-1', [
        {
          id: 'u1',
          chatId: 'chat-1',
          type: 'user',
          content: [{ type: 'text', text: 'hello world' }],
          timestamp: '2026-01-01T00:00:00.000Z',
        },
      ]),
    );

    expect(result.current.messages.map((m) => m.id)).toEqual(['u1']);
    expect(usePendingSendsStore.getState().byChat.get('chat-1')).toBeUndefined();
  });

  it('drops the optimistic message when the prompt fails', async () => {
    fakeSession.prompt.mockRejectedValueOnce(new Error('offline'));
    const { result } = renderHook(() => useChatSession('chat-1'));

    await act(async () => {
      await sendChatMessage('chat-1', 'hello world');
    });

    expect(result.current.messages).toEqual([]);
  });

  it('uploads images first and names the attachment ids in the send meta', async () => {
    await act(async () => {
      await sendChatMessage('chat-1', 'look at this', [
        { uri: 'file://x.png', base64: 'AAA', mediaType: 'image/png', name: 'x.png' },
      ]);
    });

    expect(uploadAttachments).toHaveBeenCalledWith('chat-1', [{ name: 'x.png', mediaType: 'image/png', data: 'AAA' }]);
    expect(fakeSession.prompt).toHaveBeenCalledWith('look at this', { attachmentIds: ['att-1'] });
  });

  it('carries command metadata in the send meta', async () => {
    await act(async () => {
      await sendChatMessage('chat-1', '/commit -m fix', undefined, {
        command: { name: 'commit', source: 'project', args: '-m fix' },
      });
    });

    expect(fakeSession.prompt).toHaveBeenCalledWith('/commit -m fix', {
      command: { name: 'commit', source: 'project', args: '-m fix' },
    });
  });

  it('registers an agent mention for a plain @name reference', async () => {
    await act(async () => {
      await sendChatMessage('chat-1', 'ping @reviewer please');
    });

    expect(addMention).toHaveBeenCalledWith('chat-1', 'agent', 'reviewer');
  });

  it('registers a file mention for a @path/to/file reference', async () => {
    await act(async () => {
      await sendChatMessage('chat-1', 'see @src/app.ts for details');
    });

    expect(addMention).toHaveBeenCalledWith('chat-1', 'file', 'app.ts', 'src/app.ts');
  });
});

describe('useChatSession interrupt', () => {
  it('stops the turn through the REST interrupt', () => {
    const { result } = renderHook(() => useChatInterrupt('chat-1'));

    act(() => result.current());

    expect(interruptChat).toHaveBeenCalledWith('chat-1');
  });
});

describe('useChatSession derived state', () => {
  it('exposes the open gate request and its offered options', () => {
    seed({ pendingPermissions: new Map([['chat-1', GATE]]) });
    const { result } = renderHook(() => useChatSession('chat-1'));

    expect(result.current.pendingPermission).toEqual(GATE.request);
    expect(result.current.pendingToolItemId).toBe(GATE.itemId);
    expect(result.current.pendingOptions).toEqual(OPTIONS);
  });

  it('reports no gate when none is open', () => {
    const { result } = renderHook(() => useChatSession('chat-1'));

    expect(result.current.pendingPermission).toBeNull();
    expect(result.current.pendingOptions).toBeNull();
  });

  it('is working only while the run state is running', () => {
    seed({ runStates: new Map([['chat-1', 'running']]) });
    const { result } = renderHook(() => useChatSession('chat-1'));

    expect(result.current.isWorking).toBe(true);

    act(() => useChatsStore.getState().setRunState('chat-1', 'idle'));

    expect(result.current.isWorking).toBe(false);
  });

  it('loads history until the first replay completes', () => {
    const { result } = renderHook(() => useChatSession('chat-1'));

    expect(result.current.messagesLoading).toBe(true);

    act(() => useChatsStore.getState().markHistoryLoaded('chat-1'));

    expect(result.current.messagesLoading).toBe(false);
  });

  it('stops loading as soon as messages land, even before the replay completes', () => {
    const { result } = renderHook(() => useChatSession('chat-1'));

    act(() =>
      useChatsStore
        .getState()
        .setMessages('chat-1', [
          { id: 'm1', chatId: 'chat-1', type: 'user', content: [{ type: 'text', text: 'hi' }], timestamp: 'T' },
        ]),
    );

    expect(result.current.messagesLoading).toBe(false);
  });

  it('never loads history for a draft chat', () => {
    const { result } = renderHook(() => useChatSession(DRAFT_CHAT_ID));

    expect(result.current.messagesLoading).toBe(false);
  });
});
