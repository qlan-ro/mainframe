import type { Chat } from '@qlan-ro/mainframe-types';

const DAY_MS = 24 * 60 * 60 * 1000;
const LONG_MS = 7 * DAY_MS;
const UNITS: [ms: number, name: string][] = [
  [365 * DAY_MS, 'year'],
  [30 * DAY_MS, 'month'],
  [7 * DAY_MS, 'week'],
];

/** `Last used 3 weeks ago` for a quiet chat the person hasn't written in for a week, else null. */
export function lastUsedLine(chat: Chat, now: number): string | null {
  if (chat.stoppedBy || chat.isRunning || chat.displayStatus === 'waiting') return null;
  // A worker keeps when the person wrote only since it learned to.
  const elapsed = now - Date.parse(chat.lastWrittenAt ?? chat.updatedAt);
  if (!(elapsed >= LONG_MS)) return null;
  const [ms, name] = UNITS.find(([unit]) => elapsed >= unit)!;
  const count = Math.floor(elapsed / ms);
  return `Last used ${count} ${name}${count === 1 ? '' : 's'} ago`;
}

/** What “Catch me up” shows, in its order. */
export const CATCH_UP_POINTS = [
  ['done', 'Done'],
  ['open', 'Open'],
  ['decided', 'Decided'],
] as const;
