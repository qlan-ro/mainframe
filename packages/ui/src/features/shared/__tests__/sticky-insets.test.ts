/** The sticky header stack's depth at each edge, so a fade mask starts below the headers instead of dissolving them. */
import { expect, it } from 'vitest';
import { stickyInset } from '../use-sticky-insets';

const BOUNDS = { top: 0, bottom: 500 };
const at = (top: number, bottom: number) => ({ top, bottom });

it.each([
  ['no headers', [], 0, 0],
  ['one header parked at each edge', [at(0, 40), at(460, 500)], 40, 40],
  ['two headers stacked at each edge', [at(0, 40), at(40, 70), at(460, 500), at(430, 460)], 70, 70],
  ['headers scrolled away from the edges', [at(10, 50), at(400, 440)], 0, 0],
  ['a header half a pixel off the top', [at(0.5, 40.5)], 40.5, 0],
])('measures %s', (_name, headers, top, bottom) => {
  expect(stickyInset(BOUNDS, headers, 'top')).toBe(top);
  expect(stickyInset(BOUNDS, headers, 'bottom')).toBe(bottom);
});
