import type { WorktreeSpace } from '@qlan-ro/mainframe-types';

const GB = 1_000_000_000;

/** As Finder counts: 1 GB is a billion bytes. */
export function diskSize(bytes: number): string {
  if (bytes >= GB) return `${(bytes / GB).toFixed(1)} GB`;
  return `${Math.ceil(bytes / 1_000_000)} MB`;
}

/** For a heading or a sentence: "54 GB". */
export const roundDiskSize = (bytes: number) =>
  bytes >= 10 * GB ? `${Math.round(bytes / GB)} GB` : diskSize(bytes).replace('.0 ', ' ');

export const sizeOf = (worktrees: readonly WorktreeSpace[]) => worktrees.reduce((sum, { bytes }) => sum + bytes, 0);

export const canGo = (worktrees: readonly WorktreeSpace[]) => worktrees.filter(({ stays }) => stays === null);

export const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;
