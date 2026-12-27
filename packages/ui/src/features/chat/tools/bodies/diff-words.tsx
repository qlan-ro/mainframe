import { cloneElement, isValidElement, type ReactNode } from 'react';
import { diffWordsWithSpace } from 'diff';
import { cn } from '@/lib/utils';
import type { DiffLine } from './diff-preview';

type Range = [number, number];

const MAX_JOINED_GAP = 3;
const inWord = (text: string, at: number) => /\w/.test(text[at - 1] ?? '') && /\w/.test(text[at] ?? '');

/** One piece was put in or taken out: the shared start and end around it, as whole words. */
function onePiece(before: string, after: string) {
  const [short, long] = before.length < after.length ? [before, after] : [after, before];
  let start = 0;
  while (start < short.length && short[start] === long[start]) start++;
  const tail = short.length - start;
  if (!long.endsWith(short.slice(start))) return;
  const extra = long.length - short.length;
  // The same piece can stand a few characters earlier: take the first place that cuts no word.
  while (start > 0 && inWord(long, start) && long[start - 1] === long[start + extra - 1]) start--;
  if (!extra || tail < 0) return;
  const piece = long.slice(start, start + extra);
  const range: Range = [start + piece.length - piece.trimStart().length, start + piece.trimEnd().length];
  if (range[0] >= range[1]) return;
  return before === long ? { removed: [range], added: [] } : { removed: [], added: [range] };
}

function join(ranges: Range[]): Range[] {
  const joined: Range[] = [];
  for (const [start, end] of ranges) {
    const last = joined[joined.length - 1];
    if (last && start - last[1] <= MAX_JOINED_GAP) last[1] = end;
    else joined.push([start, end]);
  }
  return joined;
}

function compare(before: string, after: string) {
  if (before.length + after.length > 2000) return;
  const changes = diffWordsWithSpace(before, after, { maxEditLength: 80 });
  if (!changes) return;
  const removed: Range[] = [];
  const added: Range[] = [];
  let left = 0,
    right = 0,
    common = 0;
  for (const part of changes) {
    const length = part.value.length;
    if (part.removed) removed.push([left, left + length]);
    else if (part.added) added.push([right, right + length]);
    else common += part.value.trim().length;
    if (!part.added) left += length;
    if (!part.removed) right += length;
  }
  if (common >= Math.min(before.trim().length, after.trim().length) / 3 && common > 0)
    return onePiece(before, after) ?? { removed: join(removed), added: join(added) };
}

export function wordRanges(lines: DiffLine[]) {
  const ranges = new Map<number, Range[]>();
  for (let i = 0; i < lines.length;) {
    if (lines[i]!.kind !== 'del') {
      i++;
      continue;
    }
    const start = i;
    const same = (kind: DiffLine['kind']) => lines[i]?.kind === kind && lines[i]?.hunk === lines[start]!.hunk;
    while (same('del')) i++;
    const split = i;
    while (same('add')) i++;
    for (let j = 0; j < Math.min(split - start, i - split); j++) {
      const pair = compare(lines[start + j]!.text, lines[split + j]!.text);
      if (!pair) continue;
      ranges.set(start + j, pair.removed);
      ranges.set(split + j, pair.added);
    }
  }
  return ranges;
}

export function markWords(node: ReactNode, ranges: Range[], added: boolean) {
  let offset = 0;
  function paint(text: string) {
    const base = offset;
    offset += text.length;
    const out: ReactNode[] = [];
    let last = 0;
    for (const [start, end] of ranges) {
      if (end <= base || start >= offset) continue;
      const from = Math.max(0, start - base);
      if (from > last) out.push(text.slice(last, from));
      last = end - base;
      out.push(
        <mark
          key={start}
          className={cn(
            'text-inherit',
            added ? 'bg-success/25' : 'bg-(--red)/25',
            start >= base && 'rounded-l-sm',
            end <= offset && 'rounded-r-sm',
          )}
        >
          {text.slice(from, last)}
        </mark>,
      );
    }
    return [...out, text.slice(last)];
  }
  if (typeof node === 'string') return paint(node);
  if (!Array.isArray(node)) return node;
  return node.map((token) =>
    isValidElement<{ children: string }>(token) ? cloneElement(token, {}, paint(token.props.children)) : token,
  );
}
