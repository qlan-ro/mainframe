import type { DiffHunk } from '@qlan-ro/mainframe-types';
import type { DiffStats } from './types';

/** Added and removed lines of a structured patch; the calculation the Edit and Write cards display. */
export function countHunkLines(hunks: readonly Pick<DiffHunk, 'lines'>[]): DiffStats {
  let added = 0;
  let removed = 0;
  for (const hunk of hunks) {
    for (const line of hunk.lines) {
      if (line.startsWith('+')) added++;
      else if (line.startsWith('-')) removed++;
    }
  }
  return { added, removed };
}

export function patchOf(result: unknown): DiffHunk[] | undefined {
  const patch = (result as { structuredPatch?: unknown } | undefined)?.structuredPatch;
  return Array.isArray(patch) ? (patch as DiffHunk[]) : undefined;
}

/** What an Edit card counts: the result's structured patch, and nothing when there is none. */
export function editDiffStats(result: unknown): DiffStats | null {
  const patch = patchOf(result);
  return patch ? countHunkLines(patch) : null;
}

/** What a Write card counts: the patch's additions, else one per line of the written content. */
export function writeAddedLines(result: unknown, content: string): number {
  const patch = patchOf(result);
  if (patch) return countHunkLines(patch).added;
  return content ? content.split('\n').length : 0;
}

export function writeDiffStats(args: Record<string, unknown>, result: unknown): DiffStats | null {
  const patch = patchOf(result);
  if (patch) return countHunkLines(patch);
  const content = typeof args.content === 'string' ? args.content : undefined;
  return content === undefined ? null : { added: writeAddedLines(result, content), removed: 0 };
}
