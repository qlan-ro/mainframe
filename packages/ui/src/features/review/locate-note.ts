/**
 * Finds where the lines a note was written on are in a later text of the file.
 *
 * Lines are matched through a diff of the two texts, not by content: a file
 * has many `}` lines, and only the diff tells which one the note was on.
 */
import { Text } from '@codemirror/state';
import { Chunk } from '@codemirror/merge';

export interface NoteAnchor {
  /** The file as it was when the note was written. */
  source: string;
  startLine: number;
  endLine: number;
}

export interface NoteLocation {
  state: 'here' | 'changed' | 'gone';
  startLine: number;
  endLine: number;
}

/** The added line break keeps a removed last line from taking the one before it into its chunk. */
const toText = (content: string) => Text.of([...content.split(/\r\n?|\n/), '']);

/** A chunk ends one past its last line, which can be past the end of the text. */
const lineAt = (text: Text, pos: number) => (pos > text.length ? text.lines + 1 : text.lineAt(pos).number);

export const diffConfig = { scanLimit: 100_000, timeout: 20 };

export function createNoteLocator(current: string | null | undefined) {
  const versions = new Map<string, { before: Text; chunks: readonly Chunk[] }>();
  let after: Text | undefined;
  return (anchor: NoteAnchor): NoteLocation => {
    const { source, startLine, endLine } = anchor;
    if (current == null || source === current) return { state: 'here', startLine, endLine };
    after ??= toText(current);
    let version = versions.get(source);
    if (!version) {
      const before = toText(source);
      version = { before, chunks: Chunk.build(before, after, diffConfig) };
      versions.set(source, version);
    }
    return place(anchor, version.before, after, version.chunks);
  };
}

function place({ startLine, endLine }: NoteAnchor, before: Text, after: Text, chunks: readonly Chunk[]): NoteLocation {
  let shift = 0;
  for (const chunk of chunks) {
    const [fromA, toA] = [lineAt(before, chunk.fromA), lineAt(before, chunk.toA)];
    const [fromB, toB] = [lineAt(after, chunk.fromB), lineAt(after, chunk.toB)];
    if (fromA > endLine) break;
    if (toA > startLine) {
      if (fromB === toB && fromA <= startLine && toA > endLine) return { state: 'gone', startLine, endLine };
      const last = after.lines - 1;
      const start = Math.min(startLine + shift, fromA < startLine ? Math.max(fromB, toB - 1) : last, last);
      return { state: 'changed', startLine: start, endLine: Math.min(start + endLine - startLine, last) };
    }
    shift += toB - fromB - (toA - fromA);
  }
  return { state: 'here', startLine: startLine + shift, endLine: endLine + shift };
}
