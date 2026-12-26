/** Where a match is in its text. */
export interface Span {
  start: number;
  end: number;
}

/** Finding in long texts: each is lower-cased once, and searched only as far as somebody looks. */
export class TextHits {
  private lower: string | undefined;
  private inText: ((at: number, length: number) => Span) | undefined;
  private readonly found: number[] = [];
  private done = false;
  private readonly needle: string;

  constructor(
    readonly text: string,
    query: string,
  ) {
    this.needle = query.toLowerCase();
  }

  /** The match at `index`. Matches may overlap, as the worker counts them. */
  at(index: number): Span | undefined {
    this.search(index);
    const at = this.found[index];
    if (at === undefined) return undefined;
    this.inText ??= originalSpans(this.text, this.lower!);
    return this.inText(at, this.needle.length);
  }

  /** How many there are. */
  count(): number {
    this.search(Infinity);
    return this.found.length;
  }

  private search(index: number): void {
    this.lower ??= this.text.toLowerCase();
    while (!this.done && this.found.length <= index) {
      const next = this.needle ? this.lower.indexOf(this.needle, (this.found[this.found.length - 1] ?? -1) + 1) : -1;
      if (next < 0) this.done = true;
      else this.found.push(next);
    }
  }
}

/** Reads places in the lower-cased text as places in the text itself: a character can grow in lower case ("İ"). */
function originalSpans(text: string, lower: string) {
  if (lower.length === text.length) return (at: number, length: number): Span => ({ start: at, end: at + length });
  const spans: Span[] = [];
  let start = 0;
  for (const character of text) {
    const grown = character.toLowerCase().length;
    const end = start + character.length;
    for (let unit = 0; unit < grown; unit++)
      spans.push(grown === character.length ? { start: start + unit, end: start + unit + 1 } : { start, end });
    start = end;
  }
  return (at: number, length: number): Span => ({ start: spans[at]!.start, end: spans[at + length - 1]!.end });
}

/** The match at `index` counted over several texts in a row, and the text it is in. */
export function hitAcross<T extends { hits: TextHits }>(texts: readonly T[], index: number) {
  let left = index;
  for (const text of texts) {
    const at = text.hits.at(left);
    if (at) return { ...text, at };
    left -= text.hits.count();
  }
  return undefined;
}

/** The Range of a span of the element's text, which markdown splits across nodes. `first` is a node that ends after it starts. */
export function rangeAt(root: Element, { start, end }: Span, first?: { node: Text; from: number }): Range | undefined {
  const range = document.createRange();
  let node = first?.node ?? null;
  let from = first?.from ?? 0;
  if (node && end <= from + node.data.length) {
    range.setStart(node, start - from);
    range.setEnd(node, end - from);
    return range;
  }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  if (node) walker.currentNode = node;
  else node = walker.nextNode() as Text | null;
  for (let begun = false; node; node = walker.nextNode() as Text | null) {
    const to = from + node.data.length;
    if (!begun && start < to) {
      range.setStart(node, start - from);
      begun = true;
    }
    if (begun && end <= to) {
      range.setEnd(node, end - from);
      return range;
    }
    from = to;
  }
  return undefined;
}
