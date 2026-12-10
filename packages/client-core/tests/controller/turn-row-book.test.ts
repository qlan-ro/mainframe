import { expect, it } from 'vitest';
import { TurnRowBook } from '../../src/controller/turn-row-book';

const RUNNING = { phase: 'running', needsYou: false } as const;
const ENDED = { phase: 'ended', needsYou: false } as const;
const turn = { turnId: 't', origin: 'prompt' } as const;

it('a continued piece keeps the first piece’s cut and facts and brings its own state', () => {
  const book = new TurnRowBook();
  book.apply({ ...turn, state: RUNNING, itemsBefore: 2, facts: { costUsd: 1 } });
  book.apply({ ...turn, state: ENDED, continued: true, itemsAfter: 5 });
  const merged = { ...turn, state: ENDED, itemsBefore: 2, itemsAfter: 5, facts: { costUsd: 1 } };
  expect(Object.fromEntries(book.current)).toEqual({ t: merged });
});

it('an older page keeps the live state, brings its own cut above and leaves no cut below', () => {
  const book = new TurnRowBook();
  const older = { turnId: 's', origin: 'prompt', state: ENDED, itemsBefore: 1 } as const;
  book.apply({ ...turn, state: RUNNING, itemsBefore: 7 });
  book.addHistory([older, { ...turn, state: ENDED, itemsAfter: 3, facts: { durationMs: 9 } }]);
  expect(Object.fromEntries(book.current)).toEqual({
    s: older,
    t: { ...turn, state: RUNNING, facts: { durationMs: 9 } },
  });
});

it('a page below keeps the held cut above and takes the cut below', () => {
  const book = new TurnRowBook();
  book.addHistory([{ ...turn, state: ENDED, itemsBefore: 4, itemsAfter: 6 }]);
  book.addHistory([{ ...turn, state: ENDED, itemsBefore: 3, itemsAfter: 2 }], 'below');
  expect(book.current.get('t')).toEqual({ ...turn, state: ENDED, itemsBefore: 4, itemsAfter: 2 });
});

it('changes identity only when something changed', () => {
  const book = new TurnRowBook();
  const empty = book.current;
  book.retain(new Set());
  expect(book.current).toBe(empty);
  book.apply({ turnId: 't', state: RUNNING });
  const one = book.current;
  expect(one).not.toBe(empty);
  book.retain(new Set(['t']));
  expect(book.current).toBe(one);
  book.retain(new Set());
  expect(book.current.size).toBe(0);
});
