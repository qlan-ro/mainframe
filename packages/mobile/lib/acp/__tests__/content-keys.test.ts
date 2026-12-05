import { expect, it } from 'vitest';
import type { DisplayContent } from '@qlan-ro/mainframe-types';
import { contentKeys } from '../segment-activity';

const tool = (id: string): DisplayContent => ({ type: 'tool_call', id, name: 'Read', input: {}, category: 'default' });
const image = (data: string): DisplayContent => ({ type: 'image', mediaType: 'image/png', data });
const text = (key: string): DisplayContent =>
  ({
    type: 'text',
    text: key,
    segment: { itemId: key, key: JSON.stringify([key, 0]), origin: 'replay', streaming: false },
  }) as DisplayContent;

it('keys blocks by identity so a block keeps its key when content is added ahead of it', () => {
  const later = [text('t'), tool('c3'), image('AAAA')];
  const extended = [tool('c1'), text('s'), ...later];
  const before = contentKeys(later);
  const after = contentKeys(extended);
  expect(after.slice(2)).toEqual(before);
  expect(new Set(after).size).toBe(after.length);
});

it('tells repeated blocks apart and keys a group by its first call', () => {
  const group: DisplayContent = { type: 'tool_group', calls: [tool('a'), tool('b')] };
  const [first, second, third] = contentKeys([image('same'), image('same'), group]);
  expect(first).not.toBe(second);
  expect(third).toBe('group:tool:a');
});

it('falls back to the index for blocks with no identity', () => {
  expect(contentKeys([{ type: 'error', message: 'x' } as DisplayContent])).toEqual([0]);
});
