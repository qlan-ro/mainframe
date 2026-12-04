/**
 * Behavior tests for `deriveContextPct` (session-bar-status.ts).
 *
 * All expected values are hardcoded. No derivation logic is re-computed here.
 * Fixtures are built via `createChatThreadState` + spreads; chatConfig fields
 * are cast the same way the config tests do (`as unknown as Chat`).
 */
import { describe, it, expect } from 'vitest';
import type { Chat } from '@qlan-ro/mainframe-types';
import { createChatThreadState, reduceChatThreadState } from '../../controller/chat-thread-state';
import type { ChatThreadState } from '../../controller/chat-thread-state';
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

  it('rounds a fractional CLI percentage to the nearest integer', () => {
    const state = withContextUsage(idleState(), 37.6);
    expect(deriveContextPct(state)).toBe(38);
  });

  it('caps CLI percentage at 100 even when the daemon reports > 100', () => {
    const state = withContextUsage(idleState(), 110);
    expect(deriveContextPct(state)).toBe(100);
  });

  it('uses CLI percentage when saved tokens would give a different estimate', () => {
    // chatConfig.lastContextTokensInput = 10_000, window = 200_000 → fallback would be 5.
    // CLI reports 38 → 38 wins.
    const stateWithTokens = reduceChatThreadState(idleState(), {
      type: 'chat.config.updated',
      chat: makeChat({ lastContextTokensInput: 10_000, lastContextMaxTokens: 200_000 }),
    });
    const state = withContextUsage(stateWithTokens, 38);
    expect(deriveContextPct(state)).toBe(38);
  });
});

// ---------------------------------------------------------------------------
// deriveContextPct — token-based fallback
// ---------------------------------------------------------------------------

describe('deriveContextPct — token-based fallback', () => {
  it('returns 25 for 50_000 tokens in a 200_000-token window', () => {
    const state = reduceChatThreadState(createChatThreadState('c1'), {
      type: 'chat.config.updated',
      chat: makeChat({ lastContextTokensInput: 50_000, lastContextMaxTokens: 200_000 }),
    });
    expect(deriveContextPct(state)).toBe(25);
  });

  it('returns 50 for 100_000 tokens in a 200_000-token window', () => {
    const state = reduceChatThreadState(createChatThreadState('c1'), {
      type: 'chat.config.updated',
      chat: makeChat({ lastContextTokensInput: 100_000, lastContextMaxTokens: 200_000 }),
    });
    expect(deriveContextPct(state)).toBe(50);
  });

  it('caps the fallback at 100 when tokens exceed the window', () => {
    const state = reduceChatThreadState(createChatThreadState('c1'), {
      type: 'chat.config.updated',
      chat: makeChat({ lastContextTokensInput: 250_000, lastContextMaxTokens: 200_000 }),
    });
    expect(deriveContextPct(state)).toBe(100);
  });

  it('rounds the fallback percentage', () => {
    // 1 / 3 * 100 = 33.33… → rounds to 33
    const state = reduceChatThreadState(createChatThreadState('c1'), {
      type: 'chat.config.updated',
      chat: makeChat({ lastContextTokensInput: 1, lastContextMaxTokens: 3 }),
    });
    expect(deriveContextPct(state)).toBe(33);
  });
});

// ---------------------------------------------------------------------------
// deriveContextPct — persisted CLI truth beats the catalog guess (#197)
// ---------------------------------------------------------------------------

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

  it('estimates 95% for 380000 / 400000 using the last reported window', () => {
    const state = reduceChatThreadState(createChatThreadState('c1'), {
      type: 'chat.config.updated',
      chat: makeChat({ lastContextTokensInput: 380_000, lastContextMaxTokens: 400_000 }),
    });
    expect(deriveContextPct(state)).toBe(95);
  });
});

// ---------------------------------------------------------------------------
// deriveContextPct — null when no data
// ---------------------------------------------------------------------------

describe('deriveContextPct — returns null when no usable data', () => {
  it.each([undefined, 0, -1])('hides usage for an unusable saved window (%s)', (lastContextMaxTokens) => {
    const state = reduceChatThreadState(createChatThreadState('c1'), {
      type: 'chat.config.updated',
      chat: makeChat({ lastContextTokensInput: 380_000, lastContextMaxTokens }),
    });
    expect(deriveContextPct(state)).toBeNull();
  });
});
