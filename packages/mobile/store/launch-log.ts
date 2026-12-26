import type { LaunchOutputEntry } from '@qlan-ro/mainframe-client-core/api/launch';

export interface LogEntry {
  timestamp: number;
  level: 'info' | 'warn' | 'error';
  text: string;
}

export function outputEntry({ stream, data }: LaunchOutputEntry): LogEntry {
  return { timestamp: Date.now(), level: stream === 'stderr' ? 'error' : 'info', text: data };
}

/** What `logs` gained since `earlier` was the whole of it. */
export function gainedSince(earlier: readonly LogEntry[], logs: readonly LogEntry[]): LogEntry[] {
  const last = earlier[earlier.length - 1];
  return logs.slice(last ? logs.lastIndexOf(last) + 1 : 0);
}

/** Whether the first `count` live chunks can be the end of what the worker kept. */
function overlaps(kept: readonly LogEntry[], live: readonly LogEntry[], count: number): boolean {
  for (let back = 1; back <= Math.min(count, kept.length); back++) {
    const saved = kept[kept.length - back]!;
    const heard = live[count - back]!;
    if (saved.text !== heard.text || saved.level !== heard.level) return false;
  }
  return true;
}

/**
 * What the worker kept of a run, followed by the live chunks it does not hold yet. At least `known` of the live chunks
 * came before the worker was asked, so it holds those. Undefined when equal chunks leave more than one way to join them,
 * unless `settle` asks for the one that repeats nothing.
 */
export function joinOutput(
  kept: readonly LogEntry[],
  live: readonly LogEntry[],
  known: number,
  settle: boolean,
): LogEntry[] | undefined {
  const joins: number[] = [];
  for (let count = known; count <= live.length; count++) if (overlaps(kept, live, count)) joins.push(count);
  if (joins.length !== 1 && !settle) return undefined;
  const held = joins[joins.length - 1] ?? known;
  return held > kept.length ? [...live] : [...kept, ...live.slice(held)];
}
