/**
 * The guard that closes a wedged hover card, and the gate that stops a
 * click-focused row from opening one. jsdom lays nothing out and knows neither
 * `:hover` nor `:focus-visible`, so rects and `matches()` are stubbed.
 */
import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { canOpenMetaCard, useHoverCardWedgeGuard } from '../use-hover-card-wedge-guard';

const close = vi.fn();

function mount(left: number, top: number, right: number, bottom: number): HTMLElement {
  const el = document.body.appendChild(document.createElement('div'));
  el.getBoundingClientRect = () => new DOMRect(left, top, right - left, bottom - top);
  return el;
}

/** A row at 100–300 × 50–90, its card at 310–500 × 100–200, and another row's card further down. */
function renderGuard({ open = true, withCard = true } = {}) {
  const row = mount(100, 50, 300, 90);
  const card = mount(310, 100, 500, 200);
  mount(310, 600, 500, 700).dataset.slot = 'hover-card-content';
  const [rowRef, cardRef] = [{ current: row }, { current: withCard ? card : null }];
  const hook = renderHook(({ isOpen }) => useHoverCardWedgeGuard(isOpen, rowRef, cardRef, close), {
    initialProps: { isOpen: open },
  });
  return { ...hook, row, card };
}

const move = (x: number, y: number, target: HTMLElement = document.body) =>
  target.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y, bubbles: true }));

const matching = (el: HTMLElement, ...selectors: string[]) =>
  Object.assign(el, { matches: (selector: string) => selectors.includes(selector) });

beforeEach(() => {
  vi.useFakeTimers();
  close.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

type Step = [x: number, y: number, crossing: boolean];
const ON_ROW: Step = [200, 70, false];

it.each<[string, { path: Step[]; closes: boolean; rests?: boolean; withCard?: boolean }]>([
  ['closes outside both the row and the card', { path: [[900, 900, false]], closes: true }],
  ['closes outside the row while no card is mounted', { path: [[900, 900, false]], closes: true, withCard: false }],
  ['stays open over the row', { path: [ON_ROW], closes: false, rests: true }],
  ['stays open in the gap past the row', { path: [[304, 70, true]], closes: false, withCard: false }],
  ['stays open over the card', { path: [[400, 150, false]], closes: false, rests: true }],
  ['closes over another row’s card', { path: [[400, 650, false]], closes: true }],
  [
    'stays open on a diagonal move to the card’s lower half',
    { path: [ON_ROW, [230, 99, true], [280, 145, true], [400, 180, false]], closes: false, rests: true },
  ],
  ['closes when the pointer rests on the way', { path: [ON_ROW, [230, 99, true]], closes: true, rests: true }],
  ['closes on a move straight down, away from the card', { path: [ON_ROW, [200, 140, false]], closes: true }],
])('%s', (_what, { path, closes, rests, withCard }) => {
  const { result } = renderGuard({ withCard });
  for (const [x, y, crossing] of path) {
    move(x, y);
    expect(result.current.current, `crossing at ${x},${y}`).toBe(crossing);
  }
  if (rests) vi.advanceTimersByTime(300);
  expect(close).toHaveBeenCalledTimes(closes ? 1 : 0);
});

it('watches only while the card is open, but knows where the pointer left the row before', () => {
  const { row, rerender } = renderGuard({ open: false });
  move(900, 900);
  move(240, 70, row);

  rerender({ isOpen: true });
  move(290, 130);
  move(400, 180);

  rerender({ isOpen: false });
  move(900, 900);
  expect(close).not.toHaveBeenCalled();
});

it('leaves the card alone while the keyboard is in it', () => {
  const { card } = renderGuard();
  const link = card.appendChild(document.createElement('button'));
  link.focus();
  matching(link, ':focus-visible');

  move(900, 900);
  expect(close).not.toHaveBeenCalled();
});

it.each([
  ['a hovered row', { row: [':hover'] }, true],
  ['a row that is neither hovered nor focused', {}, false],
  ['a click-focused row', { inside: [] }, false],
  ['a keyboard-focused row', { inside: [':focus-visible'] }, true],
  ['a keyboard focus outside the row', { outside: [':focus-visible'] }, false],
])('lets the card open by pointer or keyboard only: %s', (_what, focus: Record<string, string[]>, opens) => {
  const row = matching(document.createElement('div'), ...(focus.row ?? []));
  const focused = matching(document.createElement('button'), ...(focus.inside ?? focus.outside ?? []));
  if (focus.inside) row.append(focused);
  expect(canOpenMetaCard(row, focus.inside || focus.outside ? focused : null)).toBe(opens);
  expect(canOpenMetaCard(null, focused)).toBe(false);
});
