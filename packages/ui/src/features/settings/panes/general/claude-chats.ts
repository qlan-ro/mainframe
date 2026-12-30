import { CLAUDE_CHATS_ALWAYS } from '@qlan-ro/mainframe-types';

/** "30 days", "1 year". */
export function keptFor(days: number): string {
  const years = days / 365;
  if (Number.isInteger(years)) return `${years} ${years === 1 ? 'year' : 'years'}`;
  return `${days} ${days === 1 ? 'day' : 'days'}`;
}

export const keptAlways = (days: number) => days >= CLAUDE_CHATS_ALWAYS;
