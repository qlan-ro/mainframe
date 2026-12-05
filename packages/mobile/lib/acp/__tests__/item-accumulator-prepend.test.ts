import { expect, it } from 'vitest';
import type { SessionUpdate } from '@qlan-ro/mainframe-types';
import { AcpItemAccumulator } from '../item-accumulator';

const message = (id: string, text: string): SessionUpdate => ({
  sessionUpdate: 'agent_message',
  messageId: id,
  content: [{ type: 'text', text }],
});

it('places an earlier child after its shared parent and preserves the current parent value', () => {
  const accumulator = new AcpItemAccumulator();
  accumulator.apply(message('parent', 'current'));
  accumulator.apply(message('child-newer', 'newer'));
  accumulator.prepend([
    message('older-turn', 'older'),
    message('parent', 'stale'),
    message('child-earlier', 'earlier'),
  ]);
  expect(accumulator.itemsInOrder.map((item) => item.id)).toEqual([
    'older-turn',
    'parent',
    'child-earlier',
    'child-newer',
  ]);
  expect(accumulator.itemsInOrder[1]).toMatchObject({ content: [{ type: 'text', text: 'current' }] });
});

it('reports where an item sits, or -1 when it is not held', () => {
  const accumulator = new AcpItemAccumulator();
  accumulator.apply(message('a', 'a'));
  accumulator.apply(message('b', 'b'));
  expect([accumulator.indexOf('a'), accumulator.indexOf('b'), accumulator.indexOf('z')]).toEqual([0, 1, -1]);
});
