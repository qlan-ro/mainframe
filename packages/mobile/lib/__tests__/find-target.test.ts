import { describe, expect, it } from 'vitest';
import type { DisplayContent } from '@qlan-ro/mainframe-types';
import { blockHoldsItem, blockIndexOfItem, centerOffset } from '../find-target';

const prose = (itemId: string): DisplayContent =>
  ({
    type: 'text',
    text: itemId,
    segment: { itemId, key: JSON.stringify([itemId, 0]), origin: 'replay', streaming: false },
  }) as DisplayContent;
const call = (id: string): DisplayContent => ({ type: 'tool_call', id, name: 'Read', input: {}, category: 'default' });

describe('blockHoldsItem', () => {
  it('matches prose by its segment item and a tool call by its id', () => {
    expect(blockHoldsItem(prose('i1'), 'i1')).toBe(true);
    expect(blockHoldsItem(prose('i1'), 'i2')).toBe(false);
    expect(blockHoldsItem(call('t1'), 't1')).toBe(true);
    expect(blockHoldsItem(call('t1'), 'i1')).toBe(false);
  });

  it('looks inside tool groups and subagent cards, and matches the card by its own id', () => {
    const group: DisplayContent = { type: 'tool_group', calls: [call('t1'), call('t2')] };
    const task: DisplayContent = {
      type: 'task_group',
      agentId: 'task',
      taskArgs: {},
      calls: [prose('i9'), { type: 'tool_group', calls: [call('t3')] }],
    };
    expect(blockHoldsItem(group, 't2')).toBe(true);
    expect(blockHoldsItem(task, 'task')).toBe(true);
    expect(blockHoldsItem(task, 'i9')).toBe(true);
    expect(blockHoldsItem(task, 't3')).toBe(true);
    expect(blockHoldsItem(task, 't1')).toBe(false);
  });

  it('never matches a block that has no item of its own', () => {
    expect(blockHoldsItem({ type: 'text', text: 'plain' }, 'plain')).toBe(false);
    expect(blockHoldsItem({ type: 'image', mediaType: 'image/png', data: 'x' }, 'x')).toBe(false);
  });

  it('names the top-level block that shows the item', () => {
    const content = [prose('i1'), call('t1'), { type: 'tool_group' as const, calls: [call('t2')] }];
    expect(blockIndexOfItem({ content }, 't2')).toBe(2);
    expect(blockIndexOfItem({ content }, 'gone')).toBe(-1);
  });
});

describe('centerOffset', () => {
  const row = { rowY: 8, rowHeight: 5000, viewport: 800, content: 10000 };

  it('centres the block, not the turn, when the block is near the start of a tall turn', () => {
    // 1000 below the start of the turn: in the flipped list that is 1000 above its end.
    const offset = centerOffset({ ...row, targetY: 1008, targetHeight: 100 });
    const turnCentred = row.rowY + row.rowHeight / 2 - row.viewport / 2;

    expect(offset).toBe(8 + 5000 - 1000 - 50 - 400);
    expect(Math.abs(offset - turnCentred)).toBeGreaterThan(1000);
  });

  it('moves with the block: a block further down the turn needs a smaller offset', () => {
    const near = centerOffset({ ...row, targetY: 1008, targetHeight: 100 });
    const far = centerOffset({ ...row, targetY: 3008, targetHeight: 100 });
    expect(far).toBeLessThan(near);
    expect(near - far).toBe(2000);
  });

  it('stays inside the scrollable range, which a native scroll would otherwise ignore', () => {
    const newestEnd = centerOffset({
      rowY: 8,
      rowHeight: 5000,
      targetY: 4908,
      targetHeight: 100,
      viewport: 800,
      content: 5016,
    });
    expect(newestEnd).toBe(0);
    const oldestEnd = centerOffset({
      rowY: 4000,
      rowHeight: 1000,
      targetY: 4000,
      targetHeight: 100,
      viewport: 800,
      content: 5016,
    });
    expect(oldestEnd).toBe(5016 - 800);
  });

  it('does not clamp to the content before it is known', () => {
    const offset = centerOffset({ ...row, content: 0, targetY: 1008, targetHeight: 100 });
    expect(offset).toBe(3558);
  });
});
