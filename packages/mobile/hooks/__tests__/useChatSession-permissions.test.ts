// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import type { PermissionOption } from '@qlan-ro/mainframe-types';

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

import { useChatsStore, emptyChatsState } from '../../store/chats';
import { CHAT, GATE, OPTIONS } from './chat-session-fixtures';
import { useChatSession } from '../useChatSession';

function seed(overrides: Partial<ReturnType<typeof emptyChatsState>> = {}) {
  useChatsStore.setState({ ...emptyChatsState(), chats: [CHAT], ...overrides });
}

beforeEach(() => {
  vi.clearAllMocks();
  connectionListeners.length = 0;
  seed();
});

describe('useChatSession respondToPermission', () => {
  it('answers allow with the gate ids, the original input, and the offered allow-once option', () => {
    seed({ pendingPermissions: new Map([['chat-1', GATE]]) });
    const { result } = renderHook(() => useChatSession('chat-1'));

    act(() => result.current.respondToPermission('allow'));

    expect(fakeSession.answerGate).toHaveBeenCalledTimes(1);
    expect(fakeSession.answerGate).toHaveBeenCalledWith(
      {
        requestId: 'req_001',
        toolUseId: 'toolu_01A',
        toolName: 'Bash',
        behavior: 'allow',
        updatedInput: { command: 'ls' },
        updatedPermissions: undefined,
        message: undefined,
        executionMode: undefined,
        clearContext: undefined,
      },
      'allow-once',
    );
  });

  it('answers a durable allow with the offered allow-always option and the rules', () => {
    seed({ pendingPermissions: new Map([['chat-1', GATE]]) });
    const { result } = renderHook(() => useChatSession('chat-1'));

    act(() => result.current.respondToPermission('allow', GATE.request.suggestions));

    expect(fakeSession.answerGate.mock.calls[0]![0]).toMatchObject({
      behavior: 'allow',
      updatedPermissions: GATE.request.suggestions,
    });
    expect(fakeSession.answerGate.mock.calls[0]![1]).toBe('allow-always');
  });

  it('answers deny with the offered reject option and any override input and message', () => {
    seed({ pendingPermissions: new Map([['chat-1', GATE]]) });
    const { result } = renderHook(() => useChatSession('chat-1'));

    act(() => result.current.respondToPermission('deny', undefined, { command: 'ls -al' }, 'too risky'));

    expect(fakeSession.answerGate).toHaveBeenCalledWith(
      {
        requestId: 'req_001',
        toolUseId: 'toolu_01A',
        toolName: 'Bash',
        behavior: 'deny',
        updatedInput: { command: 'ls -al' },
        updatedPermissions: undefined,
        message: 'too risky',
        executionMode: undefined,
        clearContext: undefined,
      },
      'reject-once',
    );
  });

  it('does nothing when there is no open gate for the chat', () => {
    const { result } = renderHook(() => useChatSession('chat-1'));

    act(() => result.current.respondToPermission('deny'));

    expect(fakeSession.answerGate).not.toHaveBeenCalled();
  });
});

describe('useChatSession selectPermissionOption', () => {
  it('answers with the tapped option id and derives allow from an allow_once kind', () => {
    seed({ pendingPermissions: new Map([['chat-1', GATE]]) });
    const { result } = renderHook(() => useChatSession('chat-1'));

    act(() => result.current.selectPermissionOption(OPTIONS[0]!));

    expect(fakeSession.answerGate).toHaveBeenCalledWith(
      {
        requestId: 'req_001',
        toolUseId: 'toolu_01A',
        toolName: 'Bash',
        behavior: 'allow',
        updatedInput: { command: 'ls' },
        updatedPermissions: undefined,
      },
      'allow-once',
    );
  });

  it('carries the request suggestions when the tapped option is allow_always', () => {
    seed({ pendingPermissions: new Map([['chat-1', GATE]]) });
    const { result } = renderHook(() => useChatSession('chat-1'));

    act(() => result.current.selectPermissionOption(OPTIONS[1]!));

    expect(fakeSession.answerGate).toHaveBeenCalledWith(
      expect.objectContaining({ behavior: 'allow', updatedPermissions: GATE.request.suggestions }),
      'allow-always',
    );
  });

  it('treats an unknown option kind as deny and still sends its id verbatim', () => {
    const option: PermissionOption = { optionId: 'defer-to-owner', name: 'Ask the owner', kind: 'escalate' };
    seed({ pendingPermissions: new Map([['chat-1', { ...GATE, options: [option] }]]) });
    const { result } = renderHook(() => useChatSession('chat-1'));

    act(() => result.current.selectPermissionOption(option));

    expect(fakeSession.answerGate).toHaveBeenCalledWith(
      expect.objectContaining({ behavior: 'deny', updatedPermissions: undefined }),
      'defer-to-owner',
    );
  });
});
