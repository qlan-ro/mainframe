/**
 * Behavior tests for `deriveContextPct` (session-bar-status.ts).
 *
 * All expected values are hardcoded. No derivation logic is re-computed here.
 * Fixtures are built via `createChatThreadState` + spreads; chatConfig fields
 * are cast the same way the config tests do (`as unknown as Chat`).
 */
import { describe, it, expect } from 'vitest';
import type { Chat } from '@qlan-ro/mainframe-types';
import {
  createChatThreadState,
  reduceChatThreadState,
} from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import type { ChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { deriveContextPct } from '../session-bar-status';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Minimal Chat fixture used for chatConfig; only the fields the derivations read. */
function makeChat(overrides: Partial<Chat> = {}): Chat {
  return {
    id: 'c1',
    adapterId: 'claude',
    worktreeMissing: false,
    lastContextTokensInput: 0,
    ...overrides,
  } as unknown as Chat;
}

/** Base idle state with chatConfig populated (so worktreeMissing is accessible). */
function idleState(): ChatThreadState {
  const base = createChatThreadState('c1');
  return reduceChatThreadState(base, { type: 'chat.config.updated', chat: makeChat() });
}

/** Set contextUsage on a state. */
function withContextUsage(
  state: ChatThreadState,
  percentage: number,
  totalTokens = 0,
  maxTokens = 200_000,
): ChatThreadState {
  return reduceChatThreadState(state, { type: 'context.usage', percentage, totalTokens, maxTokens });
}

// ---------------------------------------------------------------------------
// deriveContextPct — CLI-reported usage
// ---------------------------------------------------------------------------

describe('deriveContextPct — CLI-reported contextUsage wins', () => {
  it('returns the CLI percentage (rounded) when contextUsage is present', () => {
    const state = withContextUsage(idleState(), 38);
    expect(deriveContextPct(state)).toBe(38);
  });

  it('uses the live percentage when the response omits the window', () => {
    const state = withContextUsage(idleState(), 38, 380_000, 0);
    expect(deriveContextPct(state)).toBe(38);
  });

  it('rounds a fractional CLI percentage to the nearest integer', () => {
    const state = withContextUsage(idleState(), 37.6);
    expect(deriveContextPct(state)).toBe(38);
  });

  it('caps CLI percentage at 100 even when the daemon reports > 100', () => {
    const state = withContextUsage(idleState(), 110);
    expect(deriveContextPct(state)).toBe(100);
  });

  it('uses CLI percentage when saved tokens would give a different estimate', () => {
    const stateWithTokens = reduceChatThreadState(idleState(), {
      type: 'chat.config.updated',
      chat: makeChat({
        lastContextTokensInput: 10_000,
        lastContextTotalTokens: 10_000,
        lastContextMaxTokens: 200_000,
      }),
    });
    expect(deriveContextPct(stateWithTokens)).toBe(5);
    const state = withContextUsage(stateWithTokens, 38);
    expect(deriveContextPct(state)).toBe(38);
  });
});

describe('deriveContextPct — persisted CLI totals (via chat.config.updated)', () => {
  it('uses the reported token total and window saved together', () => {
    const state = reduceChatThreadState(createChatThreadState('c1'), {
      type: 'chat.config.updated',
      chat: makeChat({
        lastContextTokensInput: 180_000,
        lastContextTotalTokens: 151_000,
        lastContextMaxTokens: 967_000,
      }),
    });
    expect(deriveContextPct(state)).toBe(16);
  });

  it('hides the percentage before the chat has ever reported a window', () => {
    const state = reduceChatThreadState(createChatThreadState('c1'), {
      type: 'chat.config.updated',
      chat: makeChat({ lastContextTokensInput: 380_000 }),
    });
    expect(deriveContextPct(state)).toBeNull();
  });

  it.each([
    [400_000, 95],
    [1_000_000, 38],
  ])('restores saved usage for a %s-token window', (lastContextMaxTokens, percent) => {
    const state = reduceChatThreadState(createChatThreadState('c1'), {
      type: 'chat.config.updated',
      chat: makeChat({ lastContextTokensInput: 380_000, lastContextTotalTokens: 380_000, lastContextMaxTokens }),
    });
    expect(deriveContextPct(state)).toBe(percent);
  });
});

// ---------------------------------------------------------------------------
// deriveContextPct — null when no data
// ---------------------------------------------------------------------------

describe('deriveContextPct — returns null when no usable data', () => {
  it.each([undefined, 0, -1])('hides usage for an unusable saved window (%s)', (lastContextMaxTokens) => {
    const state = reduceChatThreadState(createChatThreadState('c1'), {
      type: 'chat.config.updated',
      chat: makeChat({ lastContextTokensInput: 380_000, lastContextTotalTokens: 380_000, lastContextMaxTokens }),
    });
    expect(deriveContextPct(state)).toBeNull();
  });
});
