/** What a request to change files asks for: each file as the agent named it, and its lines as a diff. */
import { parsePatch } from 'diff';
import type { DiffHunk } from '@qlan-ro/mainframe-types';
import { computeFallbackHunks, countDiffStats } from '../tools/shared';
import { visibleName, visibleText } from './visible-text';

export interface RequestedEdit {
  verb: string;
  /** Absent when the agent named no file. */
  path?: string;
  movedTo?: string;
  hunks: DiffHunk[];
  /** The change as the agent sent it, when it is no diff this build can read. */
  raw?: string;
  /** The lines are one example: every match in the file changes. */
  everyMatch?: boolean;
}

interface CodexChange {
  path?: unknown;
  diff?: unknown;
  kind?: { type?: string; move_path?: string | null };
}

const CODEX_EDIT = 'file_change';
const text = (value: unknown) => (typeof value === 'string' ? value : undefined);

function wholeFile(mark: '+' | '-', content: string): DiffHunk[] {
  if (!content) return [];
  const lines = content.replace(/\n$/, '').split('\n');
  const [oldLines, newLines] = mark === '+' ? [0, lines.length] : [lines.length, 0];
  const start = (count: number) => (count ? 1 : 0);
  return [
    {
      oldStart: start(oldLines),
      oldLines,
      newStart: start(newLines),
      newLines,
      lines: lines.map((line) => mark + line),
    },
  ];
}

/** Null unless every line of `diff` is in the hunks: a line left out would be allowed unseen. */
function readUnifiedDiff(diff: string): DiffHunk[] | null {
  try {
    const hunks = parsePatch(diff).flatMap((file) => file.hunks);
    const read = hunks.reduce((count, hunk) => count + 1 + hunk.lines.length, 0);
    return read === diff.replace(/\n+$/, '').split('\n').length ? hunks : null;
  } catch {
    return null;
  }
}

function codexEdit({ path, diff, kind }: CodexChange): RequestedEdit {
  const change = text(diff) ?? '';
  const named = { path: text(path), movedTo: text(kind?.move_path) };
  if (kind?.type === 'add') return { verb: 'Create', ...named, hunks: wholeFile('+', change) };
  if (kind?.type === 'delete') return { verb: 'Delete', ...named, hunks: wholeFile('-', change) };
  const moves = named.movedTo !== undefined;
  const verb = moves ? 'Move' : 'Edit';
  // Codex repeats where a file moves to after its diff.
  const note = `\n\nMoved to: ${named.movedTo}`;
  const patch = moves && change.endsWith(note) ? change.slice(0, -note.length) : change;
  const hunks = patch.trim() ? readUnifiedDiff(patch) : [];
  return hunks ? { verb, ...named, hunks } : { verb, ...named, hunks: [], raw: patch };
}

/** The files a request changes; null for a request that is no edit. An edit that names none is an empty list. */
export function requestedEdits(tool: string, input: Record<string, unknown>): RequestedEdit[] | null {
  if (tool === CODEX_EDIT) return Array.isArray(input.changes) ? input.changes.map(codexEdit) : [];
  const path = text(input.file_path);
  const [before, after, content] = [text(input.old_string), text(input.new_string), text(input.content)];
  if (tool === 'Edit' && before !== undefined && after !== undefined)
    return [
      {
        verb: 'Edit',
        path,
        hunks: computeFallbackHunks(before, after, Infinity),
        everyMatch: input.replace_all === true,
      },
    ];
  if (tool === 'Write' && content !== undefined) return [{ verb: 'Write', path, hunks: wholeFile('+', content) }];
  return null;
}

/** The same edits with nothing in their lines left to the renderer. */
export function visibleEdits(edits: RequestedEdit[]): RequestedEdit[] {
  return edits.map((edit) => ({
    ...edit,
    raw: edit.raw === undefined ? undefined : visibleText(edit.raw),
    hunks: edit.hunks.map((hunk) => ({ ...hunk, lines: hunk.lines.map(visibleText) })),
  }));
}

// No file can be called this: `visibleText` spells out a bracket in a name.
const NO_NAME = 'a file ⟨no name⟩';

/** The verb and the files, each spelled out. */
export function editName({ verb, path, movedTo }: RequestedEdit, shorten: (path: string) => string): string {
  const name = (file: string | undefined) => (file ? visibleName(shorten(file)) : NO_NAME);
  return movedTo === undefined ? `${verb} ${name(path)}` : `${verb} ${name(path)} → ${name(movedTo)}`;
}

/** "Edit src/a.ts", or how many files when there are several. */
export function editsTitle(edits: readonly RequestedEdit[], shorten: (path: string) => string): string {
  const [first] = edits;
  if (!first) return 'Edit files';
  if (edits.length === 1) return editName(first, shorten);
  const verb = edits.every((edit) => edit.verb === first.verb) ? first.verb : 'Change';
  return `${verb} ${edits.length} files`;
}

/** Null when a part of the change can't be counted: a file written over, every match, or a diff that can't be read. */
export function editStats(edits: readonly RequestedEdit[]) {
  if (edits.length === 0 || edits.some((edit) => edit.raw !== undefined || edit.everyMatch || edit.verb === 'Write'))
    return null;
  return countDiffStats(edits.flatMap((edit) => edit.hunks));
}
