/** A `ChatActionHost` over the real reducer: no controller, no daemon. */
import { vi } from 'vitest';
import type { Chat, PromptSendMeta, QueuedMessageRef } from '@qlan-ro/mainframe-types';
import {
  createChatThreadState,
  reduceChatThreadState,
  type ChatStateEvent,
} from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import type { PromptOutcome } from '@qlan-ro/mainframe-client-core/controller/acp-prompt-submissions';
import type { ChatActionHost } from '../chat-actions';
import { MAINFRAME_PROMPTS } from './acp-test-kit';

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

/** `showsQueue`: the daemon sends queue snapshots, as a Mainframe daemon does unless told otherwise. */
export function makeHost(
  opts: { running?: boolean; queued?: QueuedMessageRef[]; chat?: Partial<Chat>; showsQueue?: boolean } = {},
) {
  let state = createChatThreadState(CHAT);
  if (opts.chat) state = { ...state, chatConfig: opts.chat as Chat };
  if (opts.running) state = reduceChatThreadState(state, { type: 'run.started' });
  if (opts.queued) state = reduceChatThreadState(state, { type: 'queued.snapshot', refs: opts.queued });
  const events: ChatStateEvent[] = [];
  const settlers: Array<(outcome: PromptOutcome) => void> = [];
  const sendPrompt = vi.fn<ChatActionHost['sendPrompt']>(async (_text, _meta, key) => {
    const outcome = new Promise<PromptOutcome>((resolve) => settlers.push(resolve));
    return { key, outcome };
  });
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
    promptExtensions: () => MAINFRAME_PROMPTS,
    showsQueue: () => opts.showsQueue ?? true,
    sendInserted: vi.fn(),
    announceUserSend: vi.fn(),
    beginSend: () => ({ live: () => true, revision: 0 }),
    confirmInserted: vi.fn(),
  };
  return {
    host,
    events,
    sendPrompt,
    prompts: (): Array<[string, PromptSendMeta]> => sendPrompt.mock.calls.map(([text, meta]) => [text, meta]),
    keys: () => sendPrompt.mock.calls.map(([, , key]) => key),
    /** Answers the `index`th prompt; the send's outcome handling runs before this resolves. */
    settle: async (index: number, outcome: PromptOutcome) => {
      settlers[index]!(outcome);
      await new Promise((resolve) => setTimeout(resolve, 0));
    },
    pending: () => Object.values(state.pendingUserMessages)[0],
  };
}

export type HostRig = ReturnType<typeof makeHost>;
