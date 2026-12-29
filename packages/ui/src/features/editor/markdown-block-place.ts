/** Names the blocks of a rendered document, which shows no line numbers: "Paragraph 1", "List item 3". */
import type { ExtraProps } from 'react-markdown';

type HastElement = NonNullable<ExtraProps['node']>;

const NAMES: Readonly<Record<string, string>> = {
  ...{ p: 'Paragraph', li: 'List item', pre: 'Code block', blockquote: 'Quote', table: 'Table' },
  ...{ h1: 'Heading', h2: 'Heading', h3: 'Heading', h4: 'Heading', h5: 'Heading', h6: 'Heading' },
};
const places = new WeakMap<HastElement, string>();

export const placeOfBlock = (node: HastElement | undefined) => node && places.get(node);

const sameLines = (a: HastElement | undefined, b: HastElement) =>
  a?.position?.start.line === b.position?.start.line && a?.position?.end.line === b.position?.end.line;

/** A rehype plugin. The paragraph that is all of a list item or a quote takes that one's name. */
export function numberBlocks() {
  return (tree: { children: readonly unknown[] }) => {
    const counts = new Map<string, number>();
    function name(node: HastElement, around: HastElement | undefined) {
      const kind = NAMES[node.tagName];
      if (!kind) return around;
      const outer = around && sameLines(around, node) ? places.get(around) : undefined;
      if (!outer) counts.set(kind, (counts.get(kind) ?? 0) + 1);
      places.set(node, outer ?? `${kind} ${counts.get(kind)}`);
      return node;
    }
    function walk(children: readonly unknown[], around?: HastElement) {
      for (const child of children as HastElement[])
        if (child.type === 'element') walk(child.children, name(child, around));
    }
    walk(tree.children);
  };
}
