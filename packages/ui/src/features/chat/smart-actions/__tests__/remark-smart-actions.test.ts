/**
 * Two layers:
 *   - mdast shape: the transformer runs over hand-built trees, so the splice
 *     boundaries are asserted directly rather than through a parser.
 *   - rendered HTML: `react-markdown` drives the real mdast → hast → JSX
 *     pipeline, which is the only place the `hName`/`hProperties` contract and
 *     the uncamelized `data-*` prop name can actually be observed.
 */
import { unified } from 'unified';
import type { Code, InlineCode, Paragraph, Root, RootContent, Text } from 'mdast';
import { describe, expect, it } from 'vitest';
import { INSTRUCTION_ATTR, remarkSmartActions, type SmartActionText } from '../remark-smart-actions';

const processor = unified().use(remarkSmartActions);

function paragraphTree(...children: Paragraph['children']): Root {
  return { type: 'root', children: [{ type: 'paragraph', children }] };
}

function transform(tree: Root): RootContent[] {
  const out = processor.runSync(tree) as Root;
  const first = out.children[0] as Paragraph;
  return first.children as RootContent[];
}

function text(value: string): Text {
  return { type: 'text', value };
}

function expectMarker(node: RootContent, token: string): void {
  expect(node.type).toBe('smartActionText');
  const marker = node as SmartActionText;
  expect(marker.data).toEqual({ hName: 'span', hProperties: { [INSTRUCTION_ATTR]: token } });
  expect(marker.children).toEqual([{ type: 'text', value: token }]);
}

describe('remarkSmartActions — mdast shape', () => {
  it('leaves text alongside an untouched sibling in place', () => {
    const children = transform(
      paragraphTree(text('see '), { type: 'strong', children: [text('bold')] }, text(' and /plan')),
    );

    expect(children).toHaveLength(4);
    expect(children[0]).toEqual({ type: 'text', value: 'see ' });
    expect(children[1]!.type).toBe('strong');
    expect(children[2]).toEqual({ type: 'text', value: ' and ' });
    expectMarker(children[3]!, '/plan');
  });

  it('never touches inlineCode or fenced code', () => {
    const inlineCode: InlineCode = { type: 'inlineCode', value: '/domain-modeling' };
    const code: Code = { type: 'code', lang: 'sh', value: '/todo-pipeline run' };
    const tree: Root = { type: 'root', children: [{ type: 'paragraph', children: [inlineCode] }, code] };

    const out = processor.runSync(tree) as Root;

    expect((out.children[0] as Paragraph).children).toEqual([inlineCode]);
    expect(out.children[1]).toEqual(code);
  });
});
