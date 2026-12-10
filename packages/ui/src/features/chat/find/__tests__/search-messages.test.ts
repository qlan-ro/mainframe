// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { searchMessages, rangeFromOffsets } from '../search-messages';

function mountThread(html: string) {
  const root = document.createElement('div');
  root.setAttribute('data-mf-chat-thread', '');
  root.innerHTML = html;
  document.body.appendChild(root);
  return root;
}
const parts = () => [...document.querySelectorAll('[data-text-part]')];
afterEach(() => document.body.replaceChildren());

it('finds every case-insensitive match, by message and text part, in order', () => {
  const root = mountThread(`
    <div data-message-id="m1"><div data-text-part>Hello world, hello again</div><div data-text-part>hello</div></div>
    <div data-message-id="m2"><div data-text-part>No matches here</div></div>
  `);
  expect(searchMessages('hello')).toEqual([
    { messageId: 'm1', partIndex: 0, charStart: 0, charEnd: 5 },
    { messageId: 'm1', partIndex: 0, charStart: 13, charEnd: 18 },
    { messageId: 'm1', partIndex: 1, charStart: 0, charEnd: 5 },
  ]);
  expect(searchMessages('')).toEqual([]);
  root.remove();
  expect(searchMessages('hello')).toEqual([]);
});

// An unresolved smart-action token leaves three adjacent text nodes, which `innerHTML` would collapse into one.
it('matches and highlights across the text nodes a split token leaves', () => {
  mountThread('<div data-message-id="m1"><div data-text-part></div></div>');
  const [part] = parts();
  part!.append('Run ', '/unknown-name', ' first');
  expect(part!.childNodes).toHaveLength(3);
  expect(searchMessages('unknown')).toEqual([{ messageId: 'm1', partIndex: 0, charStart: 5, charEnd: 12 }]);
  expect(searchMessages('Run /unknown-name f')).toEqual([{ messageId: 'm1', partIndex: 0, charStart: 0, charEnd: 19 }]);
  expect(rangeFromOffsets(part!, 0, 19)!.toString()).toBe('Run /unknown-name f');
});

it('maps offsets to a range across nested elements, and to none outside the text', () => {
  mountThread('<div data-message-id="m1"><div data-text-part>foo <b>bar</b> baz</div></div>');
  const [part] = parts();
  expect(rangeFromOffsets(part!, 4, 7)!.toString()).toBe('bar');
  expect(rangeFromOffsets(part!, 100, 105)).toBeNull();
});
