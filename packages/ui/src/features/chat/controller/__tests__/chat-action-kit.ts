/** A `ChatActionHost` over the real reducer: no controller, no daemon. */
import { vi } from 'vitest';
import type { Chat, PromptSendMeta, QueuedMessageRef } from '@qlan-ro/mainframe-types';
import {
  createChatThreadState,
  reduceChatThreadState,
  type ChatStateEvent,
} from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import type { ChatActionHost } from '../chat-actions';

export const CHAT = 'chat-1';
export const PORT = 31415;

export function ref(id: string, second: number, overrides: Partial<QueuedMessageRef> = {}): QueuedMessageRef {
  return {
    messageId: id,
    chatId: CHAT,
    uuid: `u-${id}`,
    content: `text ${id}`,
    timestamp: `2026-11-24T10:00:0${second}.000Z`,
    ...overrides,
  };
}

export function makeHost(opts: { running?: boolean; queued?: QueuedMessageRef[]; chat?: Partial<Chat> } = {}) {
  let state = createChatThreadState(CHAT);
  if (opts.chat) state = { ...state, chatConfig: opts.chat as Chat };
  if (opts.running) state = reduceChatThreadState(state, { type: 'run.started' });
  if (opts.queued) state = reduceChatThreadState(state, { type: 'queued.snapshot', refs: opts.queued });
  const events: ChatStateEvent[] = [];
  const sendPrompt = vi.fn<ChatActionHost['sendPrompt']>().mockResolvedValue({ queued: false });
  const host: ChatActionHost = {
    getPort: () => PORT,
    getDaemonId: () => CHAT,
    getState: () => state,
    dispatch: (event) => {
      events.push(event);
      state = reduceChatThreadState(state, event);
    },
    load: () => Promise.resolve(),
    sendPrompt,
    announceUserSend: vi.fn(),
  };
  return {
    host,
    events,
    sendPrompt,
    prompts: (): Array<[string, PromptSendMeta]> => sendPrompt.mock.calls,
    pending: () => Object.values(state.pendingUserMessages)[0],
  };
}

export type HostRig = ReturnType<typeof makeHost>;
