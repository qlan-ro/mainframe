import { expect, it } from 'vitest';
import type { Chat } from '@qlan-ro/mainframe-types';
import {
  createChatThreadState,
  reduceChatThreadState,
} from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { deriveContextPct } from '../session-bar-status';

/** What the chat saved (`total` tokens of a window of `max`), and what the CLI last reported live (`percent`). */
type Usage = { total?: number; max?: number; percent?: number };
function percentOf({ total, max, percent }: Usage): number | null {
  const chat = {
    id: 'c1',
    adapterId: 'claude',
    lastContextTokensInput: 180_000,
    lastContextTotalTokens: total,
    lastContextMaxTokens: max,
  } as unknown as Chat;
  let state = reduceChatThreadState(createChatThreadState('c1'), { type: 'chat.config.updated', chat });
  if (percent !== undefined)
    state = reduceChatThreadState(state, {
      type: 'context.usage',
      percentage: percent,
      totalTokens: 0,
      // A live report may omit the window.
      maxTokens: 0,
    });
  return deriveContextPct(state);
}

it.each<[string, Usage, number | null]>([
  ['the live percentage, rounded', { percent: 37.6 }, 38],
  ['the live percentage over the saved totals', { percent: 38, total: 10_000, max: 200_000 }, 38],
  ['100 at most', { percent: 110 }, 100],
  ['the saved total of the saved window', { total: 151_000, max: 967_000 }, 16],
  ['nothing before a window was ever reported', {}, null],
  ['nothing for saved tokens without their window', { total: 380_000 }, null],
  ['nothing for an empty saved window', { total: 380_000, max: 0 }, null],
  ['nothing for a negative saved window', { total: 380_000, max: -1 }, null],
])('shows %s as the context used', (_, usage, expected) => {
  expect(percentOf(usage)).toBe(expected);
});
