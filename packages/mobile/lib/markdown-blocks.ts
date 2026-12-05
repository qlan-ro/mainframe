import type { SelectableRun } from '../modules/mv-selectable-text';
import { inlineAstToRuns, type MarkdownAstNode } from './markdown-inline';

/**
 * Maps the markdown AST's block containers onto the native selectable view: one view per
 * block, not per inline run. A list or a quote becomes one run list whose paragraphs are
 * separated by "\n" runs; a table becomes one run list per row; a code body is a single run.
 * Containers holding anything the native view cannot lay out (a code fence inside a list
 * item, a heading inside a quote) map to `null` and the caller falls back to rendering their
 * children, each paragraph still selectable on its own.
 */

/** Space between list items and between quote paragraphs (the old 2pt margins, top and bottom). */
const PARAGRAPH_GAP = 4;
/** Horizontal room for a list marker and the gap after it, per nesting level. */
export const LIST_INDENT = 24;

export const TABLE_CELL_PADDING = 12;
const TABLE_MIN_COLUMN = 60;
/** Monospace glyph advance used to size table columns from their text length. */
const TABLE_CHAR_WIDTH = 7.5;

const LIST_TYPES = new Set(['bullet_list', 'ordered_list']);
const CONTAINER_TYPES = new Set(['bullet_list', 'ordered_list', 'blockquote']);
const INLINE_BLOCK_TYPES = new Set(['textgroup', 'paragraph', 'inline']);

interface Paragraph {
  runs: SelectableRun[];
  /** List marker ("•", "3.") shown before the first line. */
  marker?: string;
  /** Nesting depth; each level indents by `LIST_INDENT`. */
  level: number;
  /** Continuation paragraphs align with the item text rather than its marker. */
  hangs: boolean;
}

function markerFor(list: MarkdownAstNode, index: number, itemMarkup?: string): string {
  if (list.type === 'bullet_list') return '•';
  const start = Number(list.attributes?.start);
  const first = Number.isFinite(start) && start > 0 ? start : 1;
  return `${first + index}${itemMarkup || '.'}`;
}

/** False when the item holds a block the native view cannot lay out. */
function collectList(list: MarkdownAstNode, level: number, out: Paragraph[]): boolean {
  const items = (list.children ?? []).filter((child) => child.type === 'list_item');
  for (let i = 0; i < items.length; i++) {
    const item = items[i]!;
    let marker: string | undefined = markerFor(list, i, item.markup);
    for (const child of item.children ?? []) {
      if (INLINE_BLOCK_TYPES.has(child.type)) {
        out.push({ runs: inlineAstToRuns(child), marker, level, hangs: true });
        marker = undefined;
      } else if (LIST_TYPES.has(child.type)) {
        // An item that opens with a nested list still gets its own marker line.
        if (marker) out.push({ runs: [], marker, level, hangs: true });
        marker = undefined;
        if (!collectList(child, level + 1, out)) return false;
      } else {
        return false;
      }
    }
    if (marker) out.push({ runs: [], marker, level, hangs: true });
  }
  return true;
}

function collectQuote(quote: MarkdownAstNode, out: Paragraph[]): boolean {
  for (const child of quote.children ?? []) {
    if (child.type === 'paragraph') {
      out.push({ runs: inlineAstToRuns(child), level: 0, hangs: false });
    } else if (LIST_TYPES.has(child.type)) {
      if (!collectList(child, 0, out)) return false;
    } else {
      return false;
    }
  }
  return true;
}

function toRuns(paragraphs: Paragraph[]): SelectableRun[] {
  const visible = paragraphs.filter((p) => p.marker || p.runs.length > 0);
  const runs: SelectableRun[] = [];
  visible.forEach((paragraph, i) => {
    const last = i === visible.length - 1;
    const textIndent = paragraph.hangs ? (paragraph.level + 1) * LIST_INDENT : 0;
    const layout: Pick<SelectableRun, 'indent' | 'firstIndent' | 'spaceAfter'> = {};
    if (textIndent > 0) layout.indent = textIndent;
    // A marker line starts at its own level's gutter; text-only continuation lines hang.
    const firstIndent = paragraph.marker ? paragraph.level * LIST_INDENT : textIndent;
    if (firstIndent > 0) layout.firstIndent = firstIndent;
    if (!last) layout.spaceAfter = PARAGRAPH_GAP;

    if (paragraph.marker) runs.push({ text: `${paragraph.marker}\t`, marker: true, ...layout });
    for (const run of paragraph.runs) runs.push({ ...run, ...layout });
    if (!last) runs.push({ text: '\n', ...layout });
  });
  return runs;
}

const flattened = new WeakMap<object, SelectableRun[] | null>();

/**
 * The run list for a whole list or blockquote rendered as one native view, or `null` when
 * the container holds something that cannot flatten (and has to fall back).
 */
export function flattenBlock(node: MarkdownAstNode): SelectableRun[] | null {
  const cached = flattened.get(node);
  if (cached !== undefined) return cached;
  const paragraphs: Paragraph[] = [];
  let ok = false;
  if (LIST_TYPES.has(node.type)) ok = collectList(node, 0, paragraphs);
  else if (node.type === 'blockquote') ok = collectQuote(node, paragraphs);
  const runs = ok ? toRuns(paragraphs) : [];
  const result = ok && runs.length > 0 ? runs : null;
  flattened.set(node, result);
  return result;
}

/**
 * True when an ancestor already renders this node's subtree as one native view, so the
 * node itself must render nothing. `ancestors` are nearest-first (the markdown library's
 * convention); the outermost flattenable container wins, which keeps a flattenable list
 * inside an unflattenable quote as its own native view.
 */
export function isCoveredByFlattenedAncestor(ancestors: unknown): boolean {
  const list = (Array.isArray(ancestors) ? ancestors : [ancestors]) as (MarkdownAstNode | null | undefined)[];
  for (let i = list.length - 1; i >= 0; i--) {
    const ancestor = list[i];
    if (ancestor && CONTAINER_TYPES.has(ancestor.type) && flattenBlock(ancestor)) return true;
  }
  return false;
}

/**
 * What the native view copies for a run list: the text without list markers. The native
 * `copy(_:)` and the Quote action implement this same rule on the attributed string; this
 * is the contract they are held to.
 */
export function runsToCopyText(runs: SelectableRun[]): string {
  return runs
    .filter((run) => !run.marker)
    .map((run) => run.text)
    .join('');
}

export interface TableRowPlan {
  runs: SelectableRun[];
}

export interface TablePlan {
  /** Column widths in points, padding included. */
  columnWidths: number[];
  /** Tab stop positions that line each cell's text up under its column. */
  tabStops: number[];
  width: number;
  header: TableRowPlan | null;
  rows: TableRowPlan[];
}

function cellRuns(cell: MarkdownAstNode, base: Partial<SelectableRun>): SelectableRun[] {
  // The table is monospace throughout, so inline code needs no extra face.
  return inlineAstToRuns(cell).map(({ code: _code, ...run }) => ({ ...run, ...base }));
}

function rowRuns(
  cells: MarkdownAstNode[],
  style: (column: number) => Partial<SelectableRun>,
  columns: number,
): SelectableRun[] {
  const runs: SelectableRun[] = [];
  for (let c = 0; c < columns; c++) {
    if (c > 0) runs.push({ text: '\t' });
    const cell = cells[c];
    if (cell) runs.push(...cellRuns(cell, style(c)));
  }
  // Paragraph layout rides on every run, tab runs included: the first cell's text starts
  // one padding in, and the tab stops (see `planTable`) carry the other columns.
  return runs.map((run) => ({ ...run, firstIndent: TABLE_CELL_PADDING }));
}

function plainLength(runs: SelectableRun[]): number {
  return runs.reduce((total, run) => total + run.text.length, 0);
}

/**
 * Plans a table for native rendering: one run list per row, cells separated by tabs, with
 * column widths estimated from the longest cell like the old per-cell layout did. Copying a
 * row therefore yields tab-separated cells.
 */
export function planTable(
  table: MarkdownAstNode,
  colors: { headerColor: string; firstColumnColor: string },
): TablePlan {
  const headerCells: MarkdownAstNode[] = [];
  const bodyRows: MarkdownAstNode[][] = [];
  for (const section of table.children ?? []) {
    if (section.type === 'thead') {
      for (const tr of section.children ?? []) headerCells.push(...(tr.children ?? []));
    } else if (section.type === 'tbody') {
      for (const tr of section.children ?? []) bodyRows.push(tr.children ?? []);
    }
  }
  const columns = Math.max(headerCells.length, ...bodyRows.map((row) => row.length), 0);

  const columnWidths: number[] = [];
  for (let c = 0; c < columns; c++) {
    let longest = headerCells[c] ? plainLength(cellRuns(headerCells[c]!, {})) : 0;
    for (const row of bodyRows) longest = Math.max(longest, row[c] ? plainLength(cellRuns(row[c]!, {})) : 0);
    columnWidths.push(Math.max(longest * TABLE_CHAR_WIDTH + TABLE_CELL_PADDING * 2, TABLE_MIN_COLUMN));
  }

  const tabStops: number[] = [];
  let edge = 0;
  for (let c = 0; c < columns - 1; c++) {
    edge += columnWidths[c]!;
    tabStops.push(edge + TABLE_CELL_PADDING);
  }

  return {
    columnWidths,
    tabStops,
    width: columnWidths.reduce((total, w) => total + w, 0),
    header:
      headerCells.length > 0
        ? { runs: rowRuns(headerCells, () => ({ bold: true, upper: true, color: colors.headerColor }), columns) }
        : null,
    rows: bodyRows.map((cells) => ({
      runs: rowRuns(cells, (c) => (c === 0 ? { color: colors.firstColumnColor } : {}), columns),
    })),
  };
}
