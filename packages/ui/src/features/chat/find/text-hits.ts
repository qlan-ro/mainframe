/** Finding in long texts: each is lower-cased once, and searched only as far as somebody looks. */
export class TextHits {
  private lower: string | undefined;
  private readonly found: number[] = [];
  private done = false;

  constructor(
    readonly text: string,
    private readonly needle: string,
  ) {}

  /** Where the match at `index` starts. Matches may overlap, as the worker counts them. */
  at(index: number): number | undefined {
    const needle = this.needle.toLowerCase();
    this.lower ??= this.text.toLowerCase();
    while (!this.done && this.found.length <= index) {
      const next = needle ? this.lower.indexOf(needle, (this.found[this.found.length - 1] ?? -1) + 1) : -1;
      if (next < 0) this.done = true;
      else this.found.push(next);
    }
    return this.found[index];
  }

  all(): readonly number[] {
    this.at(Infinity);
    return this.found;
  }
}

/** The match at `index` counted over several texts in a row, and the text it is in. */
export function hitAcross<T extends { hits: TextHits }>(texts: readonly T[], index: number) {
  let left = index;
  for (const text of texts) {
    const at = text.hits.at(left);
    if (at !== undefined) return { ...text, at };
    left -= text.hits.all().length;
  }
  return undefined;
}

/** A Range per start, which come in order, over one walk of the element's text (markdown splits it across nodes). */
export function rangesAt(root: Element, starts: readonly number[], length: number): Range[] {
  const nodes: { node: Text; from: number }[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let size = 0;
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    if (node.data) nodes.push({ node, from: size });
    size += node.data.length;
  }
  const endOf = (index: number) => nodes[index]!.from + nodes[index]!.node.data.length;
  let first = 0;
  return starts.flatMap((start) => {
    if (start + length > size) return [];
    while (endOf(first) <= start) first++;
    let last = first;
    while (endOf(last) < start + length) last++;
    const range = document.createRange();
    range.setStart(nodes[first]!.node, start - nodes[first]!.from);
    range.setEnd(nodes[last]!.node, start + length - nodes[last]!.from);
    return [range];
  });
}
