import type { SelectableRun } from '../modules/mv-selectable-text';

/** A react-native-markdown-display AST node. Only the fields the walker reads are typed;
 *  the library attaches more (key, index, sourceMeta) that we don't need. */
export interface MarkdownAstNode {
  type: string;
  content?: string;
  /** Source markup: the list bullet or the ordered-list delimiter. */
  markup?: string;
  children?: MarkdownAstNode[];
  attributes?: { href?: string; [key: string]: unknown };
}

type Style = Pick<SelectableRun, 'bold' | 'italic' | 'code' | 'link'>;

/** True when the run carries no visible characters — dropping it keeps the run list tight. */
function isEmpty(run: SelectableRun): boolean {
  return run.text.length === 0;
}

function push(runs: SelectableRun[], text: string, style: Style): void {
  if (!text) return;
  const run: SelectableRun = { text };
  if (style.bold) run.bold = true;
  if (style.italic) run.italic = true;
  if (style.code) run.code = true;
  if (style.link) run.link = style.link;
  runs.push(run);
}

function walk(node: MarkdownAstNode, style: Style, runs: SelectableRun[]): void {
  switch (node.type) {
    case 'text':
      push(runs, node.content ?? '', style);
      return;
    case 'code_inline':
      push(runs, node.content ?? '', { ...style, code: true });
      return;
    case 'softbreak':
      push(runs, ' ', style);
      return;
    case 'hardbreak':
      push(runs, '\n', style);
      return;
    case 'strong':
      walkChildren(node, { ...style, bold: true }, runs);
      return;
    case 'em':
      walkChildren(node, { ...style, italic: true }, runs);
      return;
    case 'link': {
      const href = node.attributes?.href;
      walkChildren(node, href ? { ...style, link: href } : style, runs);
      return;
    }
    default:
      // inline, textgroup, s (strikethrough), and anything else: descend into children
      // when present. Container nodes (the `inline` wrapper) carry `content` set to the
      // raw source AND structured children — descending is the only way to reach nested
      // links/bold; `content` is a leaf fallback for childless nodes.
      if (node.children && node.children.length > 0) walkChildren(node, style, runs);
      else if (node.content) push(runs, node.content, style);
  }
}

function walkChildren(node: MarkdownAstNode, style: Style, runs: SelectableRun[]): void {
  for (const child of node.children ?? []) walk(child, style, runs);
}

/**
 * Flatten a markdown-display block node (paragraph, heading) into styled runs for the
 * native selectable view. Nested inline styling (bold-in-link, code, italic) is resolved
 * into a flat list; empty runs are dropped.
 */
export function inlineAstToRuns(node: MarkdownAstNode, base: Style = {}): SelectableRun[] {
  const runs: SelectableRun[] = [];
  walk(node, base, runs);
  return runs.filter((r) => !isEmpty(r));
}
