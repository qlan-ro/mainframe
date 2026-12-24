import { act } from '@testing-library/react';
import { vi } from 'vitest';
import {
  createChatThreadState,
  type ChatThreadState,
} from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import type { AcpChatController } from '@/features/chat/controller/acp-chat-controller';
import { chatSubject } from '../chat-subject';

/** A chat without a daemon, to talk in. */
export function fakeChat() {
  let state = createChatThreadState('chat-1');
  const listeners = new Set<() => void>();
  const inserted = (messageId: string) => ({
    key: messageId,
    outcome: Promise.resolve({ kind: 'inserted', messageId }),
  });
  const controller = {
    getThreadId: () => 'chat-1',
    getDaemonId: () => 'chat-1',
    hasRemoteId: () => true,
    getState: () => state,
    subscribeState: (listener: () => void) => (listeners.add(listener), () => listeners.delete(listener)),
    subscribeLive: () => () => {},
    holdActive: () => () => {},
    sendKeyed: vi.fn(async (_text: string, _key: string) => inserted('message:0:top:m1')),
    replyToPermission: vi.fn(),
    cancel: vi.fn(async () => {}),
  };
  const change = (next: Partial<ChatThreadState>) =>
    act(() => {
      state = { ...state, ...next };
      listeners.forEach((listener) => listener());
    });
  const subject = chatSubject(controller as unknown as AcpChatController, 'Release bot', vi.fn());
  return { controller, subject, change };
}
