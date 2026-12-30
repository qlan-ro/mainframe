/** The fake facade client's `session/prompt` half: each attempt waits until the test answers it. */
import { vi, type Mock } from 'vitest';
import type { PromptRequest, PromptResponse } from '@qlan-ro/mainframe-types';
import type { PromptExtensions } from '@qlan-ro/mainframe-client-core';

/** One `session/prompt` attempt, waiting until the test answers it. */
export interface FakePromptCall {
  sessionId: string;
  text: string;
  extra?: Pick<PromptRequest, '_meta'>;
  request: PromptRequest;
  /** Answers it as inserted under `messageId`. */
  insert(messageId: string): void;
  /** Answers it with a JSON-RPC error, or drops its connection with `PromptConnectionLost`. */
  refuse(error: unknown): void;
}

/** What a Mainframe daemon honors in a prompt. */
export const MAINFRAME_PROMPTS: PromptExtensions = {
  delivery: ['hold', 'steer', 'steer_only'],
  attachmentIds: true,
  turnContext: true,
  fileReference: true,
};

export interface FakePrompts {
  extensions: PromptExtensions;
  readonly drafts: boolean;
  start: Mock<(request: PromptRequest) => Promise<PromptResponse>>;
}

/** Records each attempt in `calls`, unanswered. `drafts`: whether the connection negotiated `queuedPrompts`. */
export function makeFakePrompts(
  calls: FakePromptCall[],
  extensions = MAINFRAME_PROMPTS,
  drafts: () => boolean = () => false,
): FakePrompts {
  return {
    extensions,
    get drafts() {
      return drafts();
    },
    start: vi.fn((request: PromptRequest) => {
      const { sessionId, prompt, _meta } = request;
      const text = prompt.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('');
      return new Promise<PromptResponse>((resolve, reject) => {
        calls.push({
          sessionId,
          text,
          ...(_meta && { extra: { _meta } }),
          request,
          insert: (messageId) => resolve({ messageId }),
          refuse: reject,
        });
      });
    }),
  };
}
