import { expect, it } from 'vitest';
import { heights, labelStep } from '../chart-shape';

const points = (...values: number[]) => values.map((value) => ({ label: '31 Dec', value }));

it('stands bars on zero, and spreads a line over its own range', () => {
  expect(heights(points(50, 75, 100), false)).toEqual([0.5, 0.75, 1]);
  expect(heights(points(50, 75, 100), true)).toEqual([0, 0.5, 1]);
});

it('draws values that are all the same', () => {
  expect(heights(points(0, 0), false)).toEqual([0, 0]);
  expect(heights(points(4, 4), true)).toEqual([0.5, 0.5]);
});

it('labels every point while they fit, and leaves the last one room when they do not', () => {
  expect(labelStep(points(...Array<number>(8).fill(1)))).toBe(1);
  expect(labelStep(points(...Array<number>(31).fill(1)))).toBe(5);
  expect(labelStep([{ label: 'x'.repeat(60), value: 1 }, ...points(1)])).toBe(2);
});
