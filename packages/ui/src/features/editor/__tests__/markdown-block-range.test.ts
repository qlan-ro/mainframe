/**
 * markdown-block-range — pure hast-position → source-line-range mapper.
 *
 * Fixtures are rendered through the real react-markdown pipeline (remark-gfm +
 * remark-breaks, matching MarkdownPreview's plugin list) with a spy component
 * map that captures each element's `node` prop, so the positions under test
 * are the ones production actually produces — not hand-written guesses.
 */
import type { ReactNode } from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import Markdown, { type Components, type ExtraProps } from 'react-markdown';
import remarkBreaks from 'remark-breaks';
import remarkGfm from 'remark-gfm';
import { describe, expect, it } from 'vitest';
import { getBlockRange, hasAnnotatedDescendantWithSameRange } from '../markdown-block-range';

type MdastElement = NonNullable<ExtraProps['node']>;

const LINES_50 = Array.from({ length: 50 }, (_, i) => `line ${i + 1}`).join('\n');

const ANNOTATED_TAGS = ['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'pre', 'blockquote', 'table'] as const;

function spyComponent(tag: string, sink: Record<string, MdastElement[]>) {
  return function Spy({ node, children }: ExtraProps & { children?: ReactNode }) {
    if (node) {
      (sink[tag] ??= []).push(node);
    }
    return createElement(tag, null, children);
  };
}

/** Render markdown source and collect every annotated node's real hast element, keyed by tag, in document order. */
function collectNodes(source: string): Record<string, MdastElement[]> {
  const sink: Record<string, MdastElement[]> = {};
  const components = Object.fromEntries(ANNOTATED_TAGS.map((tag) => [tag, spyComponent(tag, sink)])) as Components;
  renderToStaticMarkup(createElement(Markdown, { remarkPlugins: [remarkGfm, remarkBreaks], components }, source));
  return sink;
}

describe('markdown-block-range', () => {
  it.each([
    {
      name: 'a single paragraph',
      source: 'hello world',
      tag: 'p',
      index: 0,
      startLine: 1,
      endLine: 1,
      lineContent: 'hello world',
    },
    {
      name: 'a nested list-item paragraph, not its item',
      source: '- one\n\n  second para\n\n- two',
      tag: 'p',
      index: 1,
      startLine: 3,
      endLine: 3,
      lineContent: '  second para',
    },
    {
      name: 'a fenced code block with both fence lines',
      source: '```js\nconsole.log(1);\n```',
      tag: 'pre',
      index: 0,
      startLine: 1,
      endLine: 3,
      lineContent: '```js\nconsole.log(1);\n```',
    },
    {
      name: 'a paragraph right at the 50-line cap with its full quote',
      source: LINES_50,
      tag: 'p',
      index: 0,
      startLine: 1,
      endLine: 50,
      lineContent: LINES_50,
    },
    {
      name: 'a paragraph past the 50-line cap to an empty quote',
      source: `${LINES_50}\nline 51`,
      tag: 'p',
      index: 0,
      startLine: 1,
      endLine: 51,
      lineContent: '',
    },
  ])('getBlockRange maps $name', ({ name: _name, source, tag, index, ...expected }) => {
    const node = collectNodes(source)[tag]![index]!;
    expect(getBlockRange(node, source)).toEqual(expected);
  });

  it('getBlockRange maps a node with no position to null', () => {
    const noPosition = { type: 'element', tagName: 'p', properties: {}, children: [] } as MdastElement;
    expect(getBlockRange(noPosition, 'irrelevant')).toBeNull();
  });

  it.each([
    {
      name: 'a blockquote whose only child is a same-range paragraph',
      source: '> a',
      tag: 'blockquote',
      suppressed: true,
    },
    { name: 'that inner paragraph', source: '> a', tag: 'p', suppressed: false },
    {
      name: 'a blockquote reaching its item through a list wrapper',
      source: '> - a',
      tag: 'blockquote',
      suppressed: true,
    },
    {
      name: 'a blockquote spanning more than its paragraphs',
      source: '> a\n>\n> b',
      tag: 'blockquote',
      suppressed: false,
    },
  ])('hasAnnotatedDescendantWithSameRange for $name is $suppressed', ({ source, tag, suppressed }) => {
    expect(hasAnnotatedDescendantWithSameRange(collectNodes(source)[tag]![0]!)).toBe(suppressed);
  });
});
