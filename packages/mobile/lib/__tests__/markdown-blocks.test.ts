import { describe, it, expect } from 'vitest';
import { parser } from 'react-native-markdown-display';

import { markdownParser } from '../markdown-parser';
import type { MarkdownAstNode } from '../markdown-inline';
import {
  LIST_INDENT,
  TABLE_CELL_PADDING,
  flattenBlock,
  isCoveredByFlattenedAncestor,
  planTable,
  runsToCopyText,
} from '../markdown-blocks';

/** The AST the renderer walks: same parse, cleanup and tight-list paragraph removal. */
function ast(src: string): MarkdownAstNode[] {
  // The library types its renderer as returning a View; here it hands back the raw AST.
  const identity = ((nodes: unknown) => nodes) as unknown as Parameters<typeof parser>[1];
  return parser(src, identity, markdownParser) as unknown as MarkdownAstNode[];
}

function first(src: string, type: string): MarkdownAstNode {
  const node = ast(src).find((n) => n.type === type);
  if (!node) throw new Error(`no ${type} in ${JSON.stringify(src)}`);
  return node;
}

describe('flattenBlock lists', () => {
  it('puts a whole bullet list in one run list, one marker per item', () => {
    const runs = flattenBlock(first('- one\n- two\n- three', 'bullet_list'))!;

    expect(runs.filter((r) => r.marker)).toHaveLength(3);
    expect(runs.filter((r) => r.marker).every((r) => r.text === '•\t')).toBe(true);
  });

  it('leaves bullets and numbers out of the copied text', () => {
    expect(runsToCopyText(flattenBlock(first('- one\n- two', 'bullet_list'))!)).toBe('one\ntwo');
    expect(runsToCopyText(flattenBlock(first('1. one\n2. two', 'ordered_list'))!)).toBe('one\ntwo');
  });

  it('numbers an ordered list from its start and keeps its delimiter', () => {
    const runs = flattenBlock(first('3) three\n4) four', 'ordered_list'))!;

    expect(runs.filter((r) => r.marker).map((r) => r.text)).toEqual(['3)\t', '4)\t']);
  });

  it('keeps links, bold and code inside an item as spans of the same view', () => {
    const runs = flattenBlock(first('- see [docs](https://example.com/d) and **bold** `x`', 'bullet_list'))!;

    expect(runs).toContainEqual(expect.objectContaining({ text: 'docs', link: 'https://example.com/d' }));
    expect(runs).toContainEqual(expect.objectContaining({ text: 'bold', bold: true }));
    expect(runs).toContainEqual(expect.objectContaining({ text: 'x', code: true }));
    expect(runsToCopyText(runs)).toBe('see docs and bold x');
  });

  it('flattens nested lists into the same view, indenting each level', () => {
    const runs = flattenBlock(first('- top\n  - child\n    - grandchild', 'bullet_list'))!;
    const markers = runs.filter((r) => r.marker);

    expect(markers.map((r) => r.firstIndent)).toEqual([undefined, LIST_INDENT, LIST_INDENT * 2]);
    expect(markers.map((r) => r.indent)).toEqual([LIST_INDENT, LIST_INDENT * 2, LIST_INDENT * 3]);
    expect(runsToCopyText(runs)).toBe('top\nchild\ngrandchild');
  });

  it('mixes ordered and bullet levels', () => {
    const runs = flattenBlock(first('1. one\n   - a\n   - b\n2. two', 'ordered_list'))!;

    expect(runs.filter((r) => r.marker).map((r) => r.text)).toEqual(['1.\t', '•\t', '•\t', '2.\t']);
    expect(runsToCopyText(runs)).toBe('one\na\nb\ntwo');
  });

  it('hangs a second paragraph of an item under its text, without a marker', () => {
    const runs = flattenBlock(first('- first\n\n  second', 'bullet_list'))!;
    const second = runs.find((r) => r.text === 'second')!;

    expect(runs.filter((r) => r.marker)).toHaveLength(1);
    expect(second.firstIndent).toBe(LIST_INDENT);
    expect(second.indent).toBe(LIST_INDENT);
    expect(runsToCopyText(runs)).toBe('first\nsecond');
  });

  it('spaces items apart except after the last one', () => {
    const runs = flattenBlock(first('- a\n- b', 'bullet_list'))!;
    const a = runs.find((r) => r.text === 'a')!;
    const b = runs.find((r) => r.text === 'b')!;

    expect(a.spaceAfter).toBeGreaterThan(0);
    expect(b.spaceAfter).toBeUndefined();
    expect(runs[runs.length - 1]!.text).toBe('b');
  });

  it('gives an item that opens with a nested list its own marker line', () => {
    const runs = flattenBlock(first('- - inner', 'bullet_list'))!;

    expect(runs.filter((r) => r.marker)).toHaveLength(2);
    expect(runsToCopyText(runs)).toBe('\ninner');
  });

  it.each([
    ['a fenced code block', '- item\n\n  ```ts\n  const a = 1;\n  ```'],
    ['a blockquote', '- item\n\n  > quoted'],
    ['a heading', '- item\n\n  ### Heading'],
    ['a table', '- item\n\n  | a | b |\n  |---|---|\n  | 1 | 2 |'],
  ])('falls back (null) when an item holds %s', (_name, src) => {
    expect(flattenBlock(first(src, 'bullet_list'))).toBeNull();
  });
});

describe('flattenBlock blockquotes', () => {
  it('turns a multi-paragraph quote into one run list', () => {
    const runs = flattenBlock(first('> one\n>\n> two', 'blockquote'))!;

    expect(runsToCopyText(runs)).toBe('one\ntwo');
    expect(runs.find((r) => r.text === 'one')!.spaceAfter).toBeGreaterThan(0);
  });

  it('keeps a link and soft break inside a quoted paragraph', () => {
    const runs = flattenBlock(first('> read [this](https://example.com)\n> carefully', 'blockquote'))!;

    expect(runs).toContainEqual(expect.objectContaining({ text: 'this', link: 'https://example.com' }));
    expect(runsToCopyText(runs)).toBe('read this carefully');
  });

  it('flattens a list quoted inside it, markers excluded from copy', () => {
    const runs = flattenBlock(first('> intro\n>\n> - a\n> - b', 'blockquote'))!;

    expect(runs.filter((r) => r.marker)).toHaveLength(2);
    expect(runsToCopyText(runs)).toBe('intro\na\nb');
  });

  it.each([
    ['a heading', '> ### Note\n> text'],
    ['a code fence', '> ```\n> code\n> ```'],
    ['a nested quote', '> outer\n>\n> > inner'],
  ])('falls back (null) when it holds %s', (_name, src) => {
    expect(flattenBlock(first(src, 'blockquote'))).toBeNull();
  });
});

describe('isCoveredByFlattenedAncestor', () => {
  it('is covered inside a list that flattens', () => {
    const list = first('- a\n  - b', 'bullet_list');
    const item = list.children![0]!;

    expect(isCoveredByFlattenedAncestor([item, list])).toBe(true);
    expect(isCoveredByFlattenedAncestor([])).toBe(false);
  });

  it('lets a flattenable list stand alone inside a quote that cannot flatten', () => {
    const quote = first('> ### Title\n>\n> - a\n>   - b', 'blockquote');
    const list = quote.children!.find((c) => c.type === 'bullet_list')!;

    expect(flattenBlock(quote)).toBeNull();
    // The list itself renders (only the quote is an ancestor); its items are covered by it.
    expect(isCoveredByFlattenedAncestor([quote])).toBe(false);
    expect(isCoveredByFlattenedAncestor([list.children![0]!, list, quote])).toBe(true);
  });

  it('does not cover the children of a list that falls back', () => {
    const list = first('- item\n\n  ```\n  code\n  ```', 'bullet_list');

    expect(flattenBlock(list)).toBeNull();
    expect(isCoveredByFlattenedAncestor([list.children![0]!, list])).toBe(false);
  });
});

describe('planTable', () => {
  const colors = { headerColor: '#header', firstColumnColor: '#first' };
  const src = '| Name | Note |\n|---|---|\n| alpha | [docs](https://example.com) |\n| b | `code` x |';

  it('plans one run list per row with tab-separated cells', () => {
    const plan = planTable(first(src, 'table'), colors);

    expect(plan.rows).toHaveLength(2);
    expect(plan.header).not.toBeNull();
    expect(runsToCopyText(plan.header!.runs)).toBe('Name\tNote');
    expect(runsToCopyText(plan.rows[0]!.runs)).toBe('alpha\tdocs');
  });

  it('styles the header and first column, and keeps links tappable', () => {
    const plan = planTable(first(src, 'table'), colors);

    expect(
      plan.header!.runs.filter((r) => r.text !== '\t').every((r) => r.upper && r.bold && r.color === '#header'),
    ).toBe(true);
    expect(plan.rows[0]!.runs[0]).toMatchObject({ text: 'alpha', color: '#first' });
    expect(plan.rows[0]!.runs).toContainEqual(expect.objectContaining({ text: 'docs', link: 'https://example.com' }));
  });

  it('drops the inline-code face, since the whole table is monospace', () => {
    const plan = planTable(first(src, 'table'), colors);

    expect(plan.rows[1]!.runs.some((r) => 'code' in r)).toBe(false);
    expect(runsToCopyText(plan.rows[1]!.runs)).toBe('b\tcode x');
  });

  it('sizes columns from the longest cell and aligns tab stops under them', () => {
    const plan = planTable(first(src, 'table'), colors);

    // Longest cells are "alpha" (5) and "code x" (6): 7.5pt per character plus padding on both sides.
    expect(plan.columnWidths).toEqual([5 * 7.5 + TABLE_CELL_PADDING * 2, 6 * 7.5 + TABLE_CELL_PADDING * 2]);
    expect(plan.tabStops).toEqual([plan.columnWidths[0]! + TABLE_CELL_PADDING]);
    expect(plan.width).toBe(plan.columnWidths[0]! + plan.columnWidths[1]!);
  });

  it('indents the first cell by the cell padding on every run of the row', () => {
    const plan = planTable(first(src, 'table'), colors);

    expect(plan.rows[0]!.runs.every((r) => r.firstIndent === TABLE_CELL_PADDING)).toBe(true);
  });

  it('pads a short row out to the table width', () => {
    const plan = planTable(first('| a | b | c |\n|---|---|---|\n| 1 |', 'table'), colors);

    expect(plan.tabStops).toHaveLength(2);
    expect(runsToCopyText(plan.rows[0]!.runs)).toBe('1\t\t');
  });
});
