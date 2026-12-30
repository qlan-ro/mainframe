import { expect, it } from 'vitest';
import type { Chat } from '@qlan-ro/mainframe-types';
import { lastUsedLine } from '@qlan-ro/mainframe-client-core/sessions/view-model/last-used';

const NOW = Date.parse('2026-12-30T12:00:00Z');
const ago = (days: number) => new Date(NOW - days * 86_400_000).toISOString();
const line = (over: Partial<Chat>) => lastUsedLine({ updatedAt: ago(0), ...over } as Chat, NOW);

it.each([
  [6.9, null],
  [7, 'Last used 1 week ago'],
  [22, 'Last used 3 weeks ago'],
  [65, 'Last used 2 months ago'],
  [400, 'Last used 1 year ago'],
])('a chat written in %s days ago says %s, whatever its agent did since', (days, said) => {
  expect(line({ lastWrittenAt: ago(days) })).toBe(said);
});

it('goes by the last activity where the worker never noted a message', () => {
  expect(line({ updatedAt: ago(15) })).toBe('Last used 2 weeks ago');
  expect(line({})).toBeNull();
});

it.each<Partial<Chat>>([{ stoppedBy: { by: 'signedOut' } }, { isRunning: true }, { displayStatus: 'waiting' }])(
  'says nothing while the chat has something more pressing: %o',
  (state) => {
    expect(line({ lastWrittenAt: ago(22), ...state })).toBeNull();
  },
);
