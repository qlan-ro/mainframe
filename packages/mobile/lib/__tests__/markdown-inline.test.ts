import { describe, it, expect } from 'vitest';

import { inlineAstToRuns, type MarkdownAstNode } from '../markdown-inline';

describe('inlineAstToRuns', () => {
  it('flattens a paragraph wrapping a textgroup with a single text child', () => {
    const node: MarkdownAstNode = {
      type: 'paragraph',
      children: [
        {
          type: 'textgroup',
          children: [{ type: 'text', content: 'Hello world' }],
        },
      ],
    };

    expect(inlineAstToRuns(node)).toEqual([{ text: 'Hello world' }]);
  });

  it('marks only the strong child as bold among plain text siblings', () => {
    const node: MarkdownAstNode = {
      type: 'paragraph',
      children: [
        { type: 'text', content: 'A ' },
        { type: 'strong', children: [{ type: 'text', content: 'B' }] },
        { type: 'text', content: ' C' },
      ],
    };

    expect(inlineAstToRuns(node)).toEqual([{ text: 'A ' }, { text: 'B', bold: true }, { text: ' C' }]);
  });

  it('merges bold and italic when em is nested inside strong', () => {
    const node: MarkdownAstNode = {
      type: 'strong',
      children: [{ type: 'em', children: [{ type: 'text', content: 'both' }] }],
    };

    expect(inlineAstToRuns(node)).toEqual([{ text: 'both', bold: true, italic: true }]);
  });

  it('merges the link href with bold when a strong node is nested inside a link', () => {
    const node: MarkdownAstNode = {
      type: 'link',
      attributes: { href: 'https://x.dev' },
      children: [{ type: 'strong', children: [{ type: 'text', content: 'Click' }] }],
    };

    expect(inlineAstToRuns(node)).toEqual([{ text: 'Click', bold: true, link: 'https://x.dev' }]);
  });

  it('sets code on a top-level code_inline leaf', () => {
    const node: MarkdownAstNode = { type: 'code_inline', content: 'const x = 1' };

    expect(inlineAstToRuns(node)).toEqual([{ text: 'const x = 1', code: true }]);
  });

  it('keeps the inherited bold style when code_inline is nested inside strong', () => {
    // The code_inline branch spreads the inherited style before adding `code: true`,
    // so it does not clear bold/italic picked up from an ancestor.
    const node: MarkdownAstNode = {
      type: 'strong',
      children: [{ type: 'code_inline', content: 'x' }],
    };

    expect(inlineAstToRuns(node)).toEqual([{ text: 'x', bold: true, code: true }]);
  });

  it('renders a softbreak between two words as a single space run', () => {
    const node: MarkdownAstNode = {
      type: 'paragraph',
      children: [{ type: 'text', content: 'Hello' }, { type: 'softbreak' }, { type: 'text', content: 'world' }],
    };

    expect(inlineAstToRuns(node)).toEqual([{ text: 'Hello' }, { text: ' ' }, { text: 'world' }]);
  });

  it('renders a hardbreak between two words as a newline run', () => {
    const node: MarkdownAstNode = {
      type: 'paragraph',
      children: [{ type: 'text', content: 'Line1' }, { type: 'hardbreak' }, { type: 'text', content: 'Line2' }],
    };

    expect(inlineAstToRuns(node)).toEqual([{ text: 'Line1' }, { text: '\n' }, { text: 'Line2' }]);
  });

  it('drops empty text runs', () => {
    const node: MarkdownAstNode = {
      type: 'paragraph',
      children: [
        { type: 'text', content: '' },
        { type: 'text', content: 'kept' },
      ],
    };

    expect(inlineAstToRuns(node)).toEqual([{ text: 'kept' }]);
  });

  it('applies the base style to every produced run', () => {
    const node: MarkdownAstNode = {
      type: 'paragraph',
      children: [{ type: 'text', content: 'Heading' }],
    };

    expect(inlineAstToRuns(node, { bold: true })).toEqual([{ text: 'Heading', bold: true }]);
  });

  it('combines the base style with nested inline styling', () => {
    const node: MarkdownAstNode = {
      type: 'paragraph',
      children: [{ type: 'em', children: [{ type: 'text', content: 'X' }] }],
    };

    expect(inlineAstToRuns(node, { bold: true })).toEqual([{ text: 'X', bold: true, italic: true }]);
  });

  it('descends into an unrecognized container node type without adding style', () => {
    const node: MarkdownAstNode = {
      type: 's',
      children: [{ type: 'text', content: 'struck' }],
    };

    expect(inlineAstToRuns(node)).toEqual([{ text: 'struck' }]);
  });

  it('reads content directly off an unrecognized leaf node type', () => {
    const node: MarkdownAstNode = { type: 'unknown_type', content: 'raw' };

    expect(inlineAstToRuns(node)).toEqual([{ text: 'raw' }]);
  });

  it('descends into an inline wrapper node instead of emitting its raw content verbatim', () => {
    // react-native-markdown-display wraps a paragraph's inline content in a node that carries
    // BOTH `content` (the whole raw source string) AND `children` (the parsed nodes). Reading
    // `content` first swallows nested links/bold; this is the exact shape the real parser
    // produces for `Done — [**PR #410**](.../pull/410), a one-liner:`.
    const node: MarkdownAstNode = {
      type: 'paragraph',
      content: '',
      children: [
        {
          type: 'inline',
          content: 'Done — [**PR #410**](https://github.com/qlan-ro/mainframe/pull/410), a one-liner:',
          children: [
            { type: 'text', content: 'Done — ' },
            {
              type: 'link',
              attributes: { href: 'https://github.com/qlan-ro/mainframe/pull/410' },
              children: [{ type: 'strong', children: [{ type: 'text', content: 'PR #410' }] }],
            },
            { type: 'text', content: ', a one-liner:' },
          ],
        },
      ],
    };

    expect(inlineAstToRuns(node)).toEqual([
      { text: 'Done — ' },
      { text: 'PR #410', bold: true, link: 'https://github.com/qlan-ro/mainframe/pull/410' },
      { text: ', a one-liner:' },
    ]);
  });

  it('descends into children rather than content when a default-type container node has both', () => {
    const node: MarkdownAstNode = {
      type: 'textgroup',
      content: 'raw source text',
      children: [
        { type: 'text', content: 'structured ' },
        { type: 'strong', children: [{ type: 'text', content: 'text' }] },
      ],
    };

    expect(inlineAstToRuns(node)).toEqual([{ text: 'structured ' }, { text: 'text', bold: true }]);
  });
});
