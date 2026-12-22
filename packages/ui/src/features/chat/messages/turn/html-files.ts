/** The HTML files a turn shows by themselves: what its calls saved, and once it is over what its answer links. */
import { toolKind } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-kind';
import { resolveToolStatus } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-status';
import { argText } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-values';
import type { MessageSlice, TurnModel } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { parseFileHref } from '@/lib/files/file-href';
import { replyPaths } from '../../parts/reply-paths';
import { isHtmlPath } from '../../tools/html-preview/html-path';
import { useHtmlPreviewsEnabled } from '../../tools/html-preview/html-previews-context';
import { useTranscriptScope } from './transcript-scope';
import { useTurnSelector } from './turn-context';
import { slicesOf } from './use-slice-steps';

const MAX_FILES = 3;
const FENCE = /^(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\1`*$/gm;
const LINK_OR_CODE = /\]\(<?([^)>\s]+)>?(?:\s[^)]*)?\)|`([^`\n]+)`/g;

interface HtmlFiles {
  /** Saving call → its file. */
  readonly saved: Readonly<Record<string, string>>;
  readonly linked: readonly string[];
}

const NONE: HtmlFiles = { saved: {}, linked: [] };

/** A link may name by its project path what a call saved by its absolute one. */
function sameFile(a: string, b: string): boolean {
  const [left, right] = [a, b].map((path) => path.replace(/^\.\//, ''));
  return left === right || left!.endsWith('/' + right) || right!.endsWith('/' + left);
}

function linkedPaths(markdown: string): string[] {
  const text = markdown.replace(FENCE, '');
  const found: { at: number; path: string }[] = [];
  for (const { index: at, 1: href, 2: code } of text.matchAll(LINK_OR_CODE)) {
    const target = href && parseFileHref(href);
    if (target) found.push({ at, path: target.path });
    if (code) for (const { target } of replyPaths(code, true)) found.push({ at, path: target.path });
  }
  const prose = text.replace(LINK_OR_CODE, (match) => ' '.repeat(match.length));
  for (const { start, target } of replyPaths(prose, false)) found.push({ at: start, path: target.path });
  return found
    .sort((a, b) => a.at - b.at)
    .map(({ path }) => path)
    .filter((path) => isHtmlPath(path) && !path.startsWith('~/'));
}

export function turnHtmlFiles(
  slices: readonly MessageSlice[],
  running: boolean,
  pending: ReadonlySet<string>,
): HtmlFiles {
  const saved = new Map<string, string>();
  for (const { part } of slices.flatMap((slice) => slice.work)) {
    if (part.type !== 'tool-call' || !['write', 'edit'].includes(toolKind(part.toolName))) continue;
    const path = argText(part, 'file_path');
    if (!path || !isHtmlPath(path) || resolveToolStatus(part, pending) !== 'success') continue;
    saved.delete(path);
    saved.set(path, part.toolCallId);
  }
  const shown = [...saved].slice(-MAX_FILES);
  const linked: string[] = [];
  if (!running)
    for (const { part } of slices.flatMap((slice) => slice.answer)) {
      if (part.type !== 'text') continue;
      for (const path of linkedPaths(part.text))
        if (![...shown.map(([file]) => file), ...linked].some((other) => sameFile(path, other))) linked.push(path);
    }
  return { saved: Object.fromEntries(shown.map(([path, call]) => [call, path])), linked: linked.slice(-MAX_FILES) };
}

const known = new WeakMap<TurnModel, Map<string, { pending: ReadonlySet<string>; files: HtmlFiles }>>();
const latest = new WeakMap<MessageSlice, HtmlFiles>();

function filesOf(model: TurnModel, turnKey: string, pending: ReadonlySet<string>): HtmlFiles {
  const turns = known.get(model) ?? new Map<string, { pending: ReadonlySet<string>; files: HtmlFiles }>();
  known.set(model, turns);
  const before = turns.get(turnKey);
  if (before?.pending === pending) return before.files;
  const files = turnHtmlFiles(slicesOf(model, turnKey), model.runningKey === turnKey, pending);
  turns.set(turnKey, { pending, files });
  return files;
}

/** The files of the slice's turn, the same object while they are the same files. */
export function useTurnHtmlFiles(slice: MessageSlice): HtmlFiles {
  const enabled = useHtmlPreviewsEnabled();
  const { pendingToolIds } = useTranscriptScope();
  return useTurnSelector(({ model }) => {
    if (!enabled) return NONE;
    const next = filesOf(model, slice.turnKey, pendingToolIds);
    const before = latest.get(slice);
    if (before && JSON.stringify(before) === JSON.stringify(next)) return before;
    latest.set(slice, next);
    return next;
  }, NONE);
}
