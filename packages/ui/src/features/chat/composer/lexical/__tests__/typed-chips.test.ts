/**
 * The chips of a message as it changes, on a headless Lexical editor: typed
 * tokens become chips once finished, a `/` chip that does not open the message
 * turns back into text, and a restored value reads the same way.
 */
import { describe, expect, it } from 'vitest';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $isElementNode,
  $isTextNode,
  type LexicalEditor,
} from 'lexical';
import { $createDirectiveNode } from '@assistant-ui/react-lexical';
import { createComposerChipFormatter } from '../composer-chip-formatter';
import { $setEditorText } from '../lexical-edits';
import { insert, lineBreak, read, setup, type } from './headless-editor';

const COMMAND = { chip: '/review' };

/** Lines built the way react-lexical's SyncPlugin restores a draft: one paragraph per line, each line parsed alone. */
function restore(editor: LexicalEditor, lines: (string | { chip: string })[][]) {
  editor.update(
    () => {
      const root = $getRoot().clear();
      for (const line of lines) {
        const nodes = line.map((part) => {
          if (typeof part === 'string') return $createTextNode(part);
          const type = part.chip.startsWith('/') ? 'command' : 'mention';
          return $createDirectiveNode({ id: part.chip.slice(1), type, label: part.chip }, part.chip);
        });
        root.append($createParagraphNode().append(...nodes));
      }
      root.selectEnd();
    },
    { discrete: true },
  );
}

const textOf = (shape: string) => shape.replace(/[[\]]/g, '');

describe('typing', () => {
  it.each([
    ['an @path, not before something ends it', 'see @src/app.ts'],
    ['an @path once a space follows', 'see [@src/app.ts] '],
    ['an @path once a line break follows', 'see [@src/a.ts]\nnext '],
    ['a quoted path with spaces', '[@"docs/my notes.md"] next'],
    ['a /command that opens the message, not one later in the line', '[/review] now and /later '],
    ['a /command after leading whitespace', '  [/review] now'],
    ['no /command on a later line', 'hi\n/review now'],
    ['both parts of a command run into a mention', '[/review][@x.ts] '],
    ['no email address and no bare @', 'mail me@host.com and @ alone '],
  ])('chips %s', (_name, shape) => {
    const editor = setup();
    for (const [index, line] of textOf(shape).split('\n').entries()) {
      if (index > 0) lineBreak(editor);
      type(editor, line);
    }
    expect(read(editor)).toEqual({ shape, text: textOf(shape) });
  });

  it('leaves a token alone while the caret is still in it', () => {
    const editor = setup();
    type(editor, 'a  b');
    insert(editor, (selection) => {
      const node = selection.anchor.getNode();
      if ($isTextNode(node)) selection.setTextNodeRange(node, 2, node, 2);
    });
    type(editor, '@sr');
    expect(read(editor).shape).toBe('a @sr b');
  });

  it('does not chip an @ typed right after a mention chip: a mention needs whitespace before it', () => {
    const editor = setup();
    restore(editor, [['see ', { chip: '@a.ts' }]]);
    type(editor, '@b.ts now');
    expect(read(editor).shape).toBe('see [@a.ts]@b.ts now');
  });

  it.each([
    ['many tokens', '[@f.ts] '.repeat(150)],
    ['a recorded session label', 'see [@Fix login bug] now'],
  ])('chips %s inserted in a single update', (_name, shape) => {
    const editor = setup(createComposerChipFormatter(['Fix login bug']));
    insert(editor, (selection) => selection.insertText(textOf(shape)));
    expect(read(editor)).toEqual({ shape, text: textOf(shape) });
  });
});

describe('a /command chip', () => {
  it.each([
    ['stays when it opens a restored draft', [[COMMAND, ' now'], ['more']], '[/review] now\nmore'],
    ['is text on a later line of one', [['hi'], [COMMAND, ' now']], 'hi\n/review now'],
  ])('%s', (_name, lines, shape) => {
    const editor = setup();
    restore(editor, lines);
    expect(read(editor)).toEqual({ shape, text: textOf(shape) });
  });

  it('turns into text once text precedes it, and back once that is gone', () => {
    const editor = setup();
    restore(editor, [[], [COMMAND, ' now']]);
    const firstLine = () => $getRoot().getFirstChild();
    editor.update(() => firstLine()?.selectStart(), { discrete: true });
    expect(read(editor).shape).toBe('\n[/review] now');

    type(editor, 'hi');
    expect(read(editor)).toEqual({ shape: 'hi\n/review now', text: 'hi\n/review now' });

    editor.update(
      () => {
        const first = firstLine();
        if ($isElementNode(first)) first.clear();
      },
      { discrete: true },
    );
    expect(read(editor).shape).toBe('\n[/review] now');

    // The same on its own line.
    restore(editor, [[COMMAND, ' now']]);
    editor.update(() => $getRoot().getFirstDescendant()?.selectPrevious(), { discrete: true });
    type(editor, 'x');
    expect(read(editor)).toEqual({ shape: 'x/review now', text: 'x/review now' });
  });
});

it.each([
  ['/review @a.ts\nand @Fix login bug', '[/review] [@a.ts]\nand [@Fix login bug]'],
  ['hi\n/review', 'hi\n/review'],
  ['a\r\n@b.ts', 'a\n[@b.ts]'],
])('a value set from outside, %j, chips the message’s tokens', (value, shape) => {
  const formatter = createComposerChipFormatter(['Fix login bug']);
  const editor = setup(formatter);
  editor.update(() => $setEditorText(value, formatter), { discrete: true });
  expect(read(editor)).toEqual({ shape, text: textOf(shape) });
});

// The quadratic version took 4–30 s for these inputs; linear takes about 50–100 ms locally.
// 2 s keeps that gap on slow CI runners, which measured 547–566 ms against the old 500 ms bound.
const LINES = 3000;
const BOUND_MS = 2000;
const lines = <T>(line: (index: number) => T) => Array.from({ length: LINES }, (_, index) => line(index));

it.each<[string, (editor: LexicalEditor) => void]>([
  [
    'restoring text tokens',
    (editor) =>
      restore(
        editor,
        lines((i) => [`line ${i} see @src/f${i}.ts now`]),
      ),
  ],
  [
    'restoring /command chips',
    (editor) =>
      restore(
        editor,
        lines((i) => [COMMAND, ` now ${i}`]),
      ),
  ],
  [
    'pasting plain text',
    (editor) => insert(editor, (selection) => selection.insertRawText(lines((i) => `plain line ${i}`).join('\n'))),
  ],
])('%s stays linear over 3,000 lines', (_name, run) => {
  const editor = setup();
  const started = performance.now();
  run(editor);
  expect(performance.now() - started).toBeLessThan(BOUND_MS);
  expect(read(editor).shape.split('\n')).toHaveLength(LINES);
});
