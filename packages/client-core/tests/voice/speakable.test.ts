import { describe, expect, it } from 'vitest';
import { CODE_BLOCK, ReplyReader, voicePieces } from '../../src/voice/speakable';

const speak = (text: string) => new ReplyReader().take({ id: 'a', text, done: true });

describe('spoken paragraphs', () => {
  it.each([
    ['a fence', 'Before\n```ts\nconst key = 1;\n\nmore\n```\nAfter', ['Before', CODE_BLOCK, 'After']],
    ['a tilde fence holding backticks', '~~~\n```\nx\n```\n~~~', [CODE_BLOCK]],
    ['a fence in a list', '- run:\n  ```sh\n  rm x\n  ```', ['run:', CODE_BLOCK]],
    ['a fence never closed', 'Look:\n```\nsecret', ['Look:', CODE_BLOCK]],
    ['indented code', 'Look:\n\n    secret()', ['Look:', CODE_BLOCK]],
    ['a paragraph inside a list item', '1. Build it\n\n    Then test it.', ['1. Build it', 'Then test it.']],
    ['a paragraph inside a nested item', '- a\n  - b\n\n      more', ['a\nb', 'more']],
    ['code inside a list item', '- run\n\n      secret()', ['run', CODE_BLOCK]],
    ['code after a list ended', '- run\n\nThen:\n\n    secret()', ['run', 'Then:', CODE_BLOCK]],
    ['code after a fence that holds a list', '```\n- a\n```\n\n    secret()', [CODE_BLOCK, CODE_BLOCK]],
    ['a link', 'See [the **guide**](https://a.dev/x_(1)) now.', ['See the guide now.']],
    ['a code link', 'Open [`main.rs`](src/main.rs#L3).', ['Open main.rs.']],
    ['a bare address', 'At https://www.example.com/a?b=c.', ['At example.com.']],
    ['an image', '![a chart](x.png)', ['a chart']],
    [
      'emphasis',
      '**Bold** _it_ *too* ~~gone~~ snake_case_name 2 * 3 * 4',
      ['Bold it too gone snake_case_name 2 * 3 * 4'],
    ],
    ['inline code', 'Call `__init__` and `a*b*c`.', ['Call __init__ and a*b*c.']],
    ['a heading and list', '## Done\n- [x] one\n- two\n1. three', ['Done\none\ntwo\n1. three']],
    ['a quote wrapped mid-sentence', '> one\n> two', ['one two']],
    ['a table', '| A | B |\n|---|---|\n| 1 | 2 |', ['A, B\n1, 2']],
    ['nothing to say', '---\n\n<!-- note -->\n\n[a]: https://b.dev', []],
  ])('reads %s', (_, text, spoken) => {
    expect(speak(text)).toEqual(spoken);
  });

  it('gives a paragraph only once it is finished, and only once', () => {
    const reader = new ReplyReader();
    const take = (text: string, done = false) => reader.take({ id: 'a', text, done });
    expect(take('One')).toEqual([]);
    expect(take('One.\n\nTw')).toEqual(['One.']);
    expect(take('One.\n\nTwo.\n\n```\nx\n\n')).toEqual(['Two.']);
    expect(take('One.\n\nTwo.\n\n```\nx\n\ny\n```\n\nEnd', true)).toEqual([CODE_BLOCK, 'End']);
    expect(take('One.\n\nTwo.\n\n```\nx\n\ny\n```\n\nEnd', true)).toEqual([]);
    expect(reader.take({ id: 'b', text: 'One.', done: true })).toEqual(['One.']);
  });
});

describe('voicePieces', () => {
  const bytes = (text: string) => new TextEncoder().encode(text).length;

  it('splits at sentence ends and loses nothing', () => {
    const text = Array.from({ length: 60 }, (_, n) => `This is sentence number ${n}.`).join(' ');
    const pieces = voicePieces(text);
    expect(pieces.length).toBeGreaterThan(1);
    expect(pieces.every((piece) => piece.endsWith('.'))).toBe(true);
    expect(pieces.join(' ')).toBe(text);
  });

  it.each([
    ['one long sentence', 'word '.repeat(400)],
    ['one long word', 'x'.repeat(1_800)],
    ['a script without spaces', '語'.repeat(700)],
    ['emoji', '😀'.repeat(400)],
  ])('stays within 500 tokens for %s', (_, text) => {
    const pieces = voicePieces(text);
    // A token is at least one byte, so 500 bytes can never be more than 500 tokens.
    expect(Math.max(...pieces.map(bytes))).toBeLessThanOrEqual(500);
    expect(pieces.join('').replace(/\s/g, '')).toBe(text.replace(/\s/g, ''));
  });
});
