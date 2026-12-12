import { afterEach, expect, it, vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { TextMessagePartProvider } from '@assistant-ui/react';
import type { Root } from 'mdast';
import { unified, type PluggableList, type Processor } from 'unified';
import { MarkdownBody, MarkdownText } from '../markdown-text';
import {
  MarkdownParseCache,
  entryBytes,
  markdownParseCache,
  withParseCache,
  withoutKeep,
} from '../markdown-parse-cache';
import { isGrowingTail } from '../parse-cache-block';

/** A transformer that edits the tree in place, as `remarkAppLinks` does. */
const appendBreak = () => (tree: Root) => void tree.children.push({ type: 'thematicBreak' });
const TRANSFORMS = [appendBreak];

/** Runs each text through a fresh processor, as a mount does, and counts the parses. */
function counting() {
  const parsed: string[] = [];
  function parser(this: Processor) {
    this.parser = (doc: string): Root => {
      parsed.push(doc);
      return { type: 'root', children: [{ type: 'paragraph', children: [{ type: 'text', value: doc }] }] };
    };
  }
  const run = (doc: string, list: PluggableList, added: PluggableList = []) => {
    const processor = unified().use(parser).use(list).use(added);
    return processor.runSync(processor.parse(doc)) as Root;
  };
  return { parsed, run };
}

afterEach(() => markdownParseCache.clear());

it('parses a text once and hands every read its own tree, which transforms may edit', () => {
  const cache = new MarkdownParseCache();
  const { parsed, run } = counting();
  const trees = [1, 2, 3].map(() => run('hello', withParseCache(TRANSFORMS, cache)));
  expect(parsed).toEqual(['hello']);
  // One break each: a shared tree would carry the earlier runs' breaks.
  for (const tree of trees) expect(tree.children.map((node) => node.type)).toEqual(['paragraph', 'thematicBreak']);
});

it('keys by the whole processor: the same plugins share, and any added plugin or option does not', () => {
  const cache = new MarkdownParseCache();
  const { parsed, run } = counting();
  const list = withParseCache(TRANSFORMS, cache);
  run('same', list);
  run('same', withParseCache([...TRANSFORMS], cache));
  expect(parsed).toHaveLength(1);
  // Streamdown appends its own plugins (cjk, math, literal tags) after the caller's list.
  const added = (_options?: { tags: string[] }) => () => undefined;
  run('same', list, [added]);
  run('same', list, [[added, { tags: ['x'] }]]);
  expect(parsed).toHaveLength(3);
});

it('its read-only list reads what is kept and keeps nothing', () => {
  const cache = new MarkdownParseCache();
  const { parsed, run } = counting();
  const list = withParseCache(TRANSFORMS, cache);
  expect(withoutKeep(list)).toBe(withoutKeep(list));
  run('growing', withoutKeep(list));
  expect(cache.size).toBe(0);
  run('settled', list);
  run('settled', withoutKeep(list));
  expect(parsed).toEqual(['growing', 'settled']);
});

it('stays within its budget: drops the least recently read, and never keeps a text bigger than all of it', () => {
  const tree: Root = { type: 'root', children: [] };
  // Room for exactly two entries of a four-character key.
  const budget = 2 * entryBytes('aaaa', tree);
  const cache = new MarkdownParseCache(budget);
  cache.keep('aaaa', tree);
  cache.keep('bbbb', tree);
  cache.take('aaaa');
  cache.keep('cccc', tree);
  cache.keep('d'.repeat(budget), tree);
  expect(['aaaa', 'bbbb', 'cccc'].map((key) => cache.take(key))).toEqual([tree, undefined, tree]);
  expect([cache.size, cache.bytes]).toEqual([2, budget]);
});

it('renders a settled reply the same from the cache, app links included', () => {
  const body = <MarkdownBody text={'First **bold** line.\n\nOpen vscode://file/src/a.ts here.'} cacheParse />;
  const first = render(body);
  const html = first.container.innerHTML;
  expect(first.container.querySelector('a')).toHaveTextContent('vscode://file/src/a.ts');
  expect(markdownParseCache.size).toBe(2);
  first.unmount();
  const keep = vi.spyOn(markdownParseCache, 'keep');
  expect(render(body).container.innerHTML).toBe(html);
  expect(keep).not.toHaveBeenCalled();
  keep.mockRestore();
});

it('keeps the finished blocks of a reply as it reveals, and its tail once, when the reveal is over', async () => {
  const part = (text: string, running: boolean) => (
    <TextMessagePartProvider text={text} isRunning={running}>
      <MarkdownText type="text" text={text} />
    </TextMessagePartProvider>
  );
  const keep = vi.spyOn(markdownParseCache, 'keep');
  const kept = () => keep.mock.calls.map(([key]) => key.slice(key.indexOf('\0') + 1));
  const { container, rerender } = render(part('First paragraph.\n\nSecond **still typ', true));
  await waitFor(() => expect(container).toHaveTextContent('Second still typ'));
  expect(kept()).toEqual(['First paragraph.\n\n']);

  const tail = `Second **still typing**${' and on'.repeat(20)}.`;
  rerender(part(`First paragraph.\n\n${tail}`, false));
  await waitFor(() => expect(container).toHaveTextContent(/and on\.$/));
  expect(kept()).toEqual(['First paragraph.\n\n', tail]);
  keep.mockRestore();
});

it.each([
  ['one\n\n', 'one\n\ntwo\n\nthr', false],
  ['two\n\n', 'one\n\ntwo\n\nthr', false],
  ['thr', 'one\n\ntwo\n\nthr', true],
  // The stream paused on a line break.
  ['- a\n- b\n', 'intro\n\n- a\n- b\n', true],
  // The repair closed the fence, so the block is not in the raw text.
  ['```ts\nconst a = 1;\n```', 'Intro\n\n```ts\nconst a = 1;', true],
])('the block %j of %j is the growing tail: %s', (block, text, tail) => {
  expect(isGrowingTail(block, text)).toBe(tail);
});
