import type { AccumulatedItem } from './acp-item-accumulator';
import type { ContentPart } from './content';
import type { ChildrenMap, ParsedItem } from './convert-acp-container';

interface Built {
  readonly deps: readonly AccumulatedItem[];
  readonly parts: readonly ContentPart[];
}

const built = new WeakMap<ParsedItem, Built>();

export function sameDeps(a: readonly AccumulatedItem[], b: readonly AccumulatedItem[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** The items plus every descendant item a nested transcript would read, in a stable walk order. */
export function collectDeps(items: readonly ParsedItem[], children: ChildrenMap, into: AccumulatedItem[]): void {
  for (const parsed of items) {
    into.push(parsed.item);
    if (parsed.item.kind !== 'tool-call') continue;
    const nested = children.get(parsed.item.id);
    if (nested) collectDeps(nested, children, into);
  }
}

/** An item's parts stay the same objects until it, or a step under it, changes: rows re-render on a new part. */
export function keptParts(
  parsed: ParsedItem,
  children: ChildrenMap,
  build: () => readonly ContentPart[],
): readonly ContentPart[] {
  const deps: AccumulatedItem[] = [];
  collectDeps([parsed], children, deps);
  const last = built.get(parsed);
  if (last && sameDeps(last.deps, deps)) return last.parts;
  const parts = build();
  built.set(parsed, { deps, parts });
  return parts;
}
