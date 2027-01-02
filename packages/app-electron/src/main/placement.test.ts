import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { fitted, readPlacement, savePlacement, type Box } from './placement';

const box = (x: number, y: number, width: number, height: number): Box => ({ x, y, width, height });
const LAPTOP = box(0, 0, 2000, 1300);
const LEFT = box(-4000, -600, 4000, 1800);

it.each([
  ['on a screen to the left', box(-3800, -550, 1450, 900), [LAPTOP, LEFT], box(-3800, -550, 1450, 900)],
  ['on the main screen', box(120, 80, 1100, 750), [LAPTOP, LEFT], box(120, 80, 1100, 750)],
  [
    'over an edge, on the screen with more of it',
    box(-1500, -10, 1600, 800),
    [LAPTOP, LEFT],
    box(-1600, -10, 1600, 800),
  ],
  ['over an edge without a neighbour', box(-4, 80, 1100, 750), [LAPTOP], box(0, 80, 1100, 750)],
  ['larger than its screen', box(100, 100, 3000, 2000), [LAPTOP], LAPTOP],
  ['on a screen that is gone', box(-3800, -550, 1450, 900), [LAPTOP], null],
  ['without any screen', box(0, 0, 100, 100), [], null],
])('puts back a window that was %s', (_where, saved, screens, placed) => {
  expect(fitted(saved, screens)).toEqual(placed);
});

it('reads back what it saved, and starts afresh from a file it cannot use', () => {
  const folder = mkdtempSync(join(tmpdir(), 'mf-placement-'));
  const file = join(folder, 'window.json');
  const placement = { normal: box(-10, 20, 900, 700), maximized: true, fullscreen: false };
  expect(readPlacement(file)).toBeNull();
  savePlacement(file, placement);
  expect(readPlacement(file)).toEqual(placement);
  for (const broken of ['', '{', '{}', JSON.stringify({ ...placement, normal: box(0, 0, 0, 700) })]) {
    writeFileSync(file, broken);
    expect(readPlacement(file), broken).toBeNull();
  }
  rmSync(folder, { recursive: true });
});
