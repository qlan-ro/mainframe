/** The query's matches that are on screen: a long chat holds far more than the browser can highlight. */
import { rangeAt, TextHits } from './text-hits';

const MAX_IN_SIGHT = 2_000;

export interface Area {
  top: number;
  bottom: number;
}

interface Part {
  root: Element;
  hits: TextHits;
  area: Area;
  ranges: Range[];
}

/** The first number from `from` up to `to` that `holds`, which all after it do too. */
function firstWhere(from: number, to: number, holds: (value: number) => boolean): number {
  let [low, high] = [from, to];
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (holds(middle)) high = middle;
    else low = middle + 1;
  }
  return low;
}

function inSight(element: Element, area: Area): boolean {
  const { top, bottom, height } = element.getBoundingClientRect();
  if (!height) return getComputedStyle(element).display === 'contents';
  return bottom > area.top && top < area.bottom;
}

function addFrom(node: Text, from: number, { root, hits, area, ranges }: Part): void {
  const to = from + node.data.length;
  const count = hits.count();
  const first = firstWhere(0, count, (index) => hits.at(index)!.start >= from);
  const last = firstWhere(first, count, (index) => hits.at(index)!.start >= to);
  const range = (index: number) => rangeAt(root, hits.at(index)!, { node, from })!;
  const start = firstWhere(first, last, (index) => range(index).getBoundingClientRect().bottom > area.top);
  for (let index = start; index < last && ranges.length < MAX_IN_SIGHT; index++) {
    const next = range(index);
    if (next.getBoundingClientRect().top >= area.bottom) return;
    ranges.push(next);
  }
}

/** Reads `node`, whose text starts at `from` in its part, and returns where it ends. */
function read(node: Node, from: number, part: Part): number {
  if (node.nodeType === Node.TEXT_NODE) {
    addFrom(node as Text, from, part);
    return from + (node as Text).data.length;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return from;
  if (!inSight(node as Element, part.area)) return from + (node.textContent?.length ?? 0);
  let end = from;
  for (const child of node.childNodes) end = read(child, end, part);
  return end;
}

/** Keeps what it found in a text while that text stays the same. */
export function hitFinder(query: string) {
  const known = new WeakMap<Element, TextHits>();
  const hitsOf = (root: Element) => {
    const text = root.textContent ?? '';
    const held = known.get(root);
    if (held?.text === text) return held;
    const hits = new TextHits(text, query);
    known.set(root, hits);
    return hits;
  };
  return (roots: Iterable<Element>, area: Area): Range[] => {
    const ranges: Range[] = [];
    for (const root of roots)
      if (ranges.length < MAX_IN_SIGHT && inSight(root, area))
        read(root, 0, { root, hits: hitsOf(root), area, ranges });
    return ranges;
  };
}
