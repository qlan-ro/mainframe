import { describe, expect, it } from 'vitest';
import {
  advanceReveal,
  initialReveal,
  isRevealing,
  reconcileReveal,
  shownText,
  type RevealState,
} from '../smooth-text';

const LONG = 'The quick brown fox jumps over the lazy dog. '.repeat(8);
const run = (state: RevealState, ms: number, step = 16) => {
  let next = state;
  for (let t = 0; t < ms; t += step) next = advanceReveal(next, step);
  return next;
};

describe('revealing streamed text', () => {
  it('starts live text empty and reveals a growing prefix, then all of it', () => {
    const start = initialReveal(LONG, true);
    expect(shownText(start)).toBe('');

    const part = run(start, 100);
    expect(shownText(part).length).toBeGreaterThan(0);
    expect(shownText(part).length).toBeLessThan(LONG.length);
    expect(LONG.startsWith(shownText(part))).toBe(true);

    expect(shownText(run(start, 2000))).toBe(LONG);
  });

  it('shows text that is already complete at once', () => {
    expect(shownText(initialReveal(LONG, false))).toBe(LONG);
    expect(isRevealing(initialReveal(LONG, false))).toBe(false);
  });

  it('speeds up as the backlog grows but never stalls on a short one', () => {
    const small = advanceReveal(initialReveal('x'.repeat(20), true), 16).shown;
    const large = advanceReveal(initialReveal('x'.repeat(2000), true), 16).shown;
    expect(small).toBeGreaterThanOrEqual(1);
    expect(large).toBeGreaterThan(small);
  });

  it('keeps its place when more text arrives, and finishes revealing a stream that completes mid-way', () => {
    const part = run(initialReveal(LONG, true), 80);
    const more = reconcileReveal(part, LONG + 'And more.', false);

    expect(more.shown).toBe(part.shown);
    expect(shownText(more).length).toBeLessThan((LONG + 'And more.').length);
    expect(shownText(run(more, 2000))).toBe(LONG + 'And more.');
  });

  it('starts over for live text that is not an extension, and shows completed replacement text whole', () => {
    const part = run(initialReveal(LONG, true), 80);

    expect(shownText(reconcileReveal(part, 'Something else entirely', true))).toBe('');
    expect(shownText(reconcileReveal(part, 'Something else entirely', false))).toBe('Something else entirely');
  });

  it('returns the same state for the same text, so a render changes nothing', () => {
    const state = initialReveal(LONG, true);
    expect(reconcileReveal(state, LONG, true)).toBe(state);
    expect(advanceReveal(shownAll(), 16)).toBe(shownAll.last);
  });

  it('never stops between the halves of a surrogate pair', () => {
    const emoji = '😀'.repeat(40);
    for (let t = 16; t < 400; t += 16) {
      const text = shownText(run(initialReveal(emoji, true), t));
      expect(text).toBe(Array.from(text).join(''));
    }
  });

  it('preserves whitespace and literal markup exactly', () => {
    const raw = '\n **plain**\n\tline\n  ';
    expect(shownText(run(initialReveal(raw, true), 2000))).toBe(raw);
  });
});

function shownAll() {
  shownAll.last = initialReveal('done', false);
  return shownAll.last;
}
shownAll.last = initialReveal('', false);
