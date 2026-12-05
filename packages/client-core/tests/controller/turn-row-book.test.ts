import { describe, expect, it } from 'vitest';
import { TurnRowBook } from '../../src/controller/turn-row-book';

const RUNNING = { phase: 'running', needsYou: false } as const;
const ENDED = { phase: 'ended', needsYou: false } as const;

describe('TurnRowBook (todo #467)', () => {
  it('a continued piece keeps the first piece’s cut and facts and brings its own state', () => {
    const book = new TurnRowBook();
    book.apply({ turnId: 't', origin: 'prompt', state: RUNNING, itemsBefore: 2, facts: { costUsd: 1 } });
    book.apply({ turnId: 't', origin: 'prompt', state: ENDED, continued: true, itemsAfter: 5 });
    expect(book.current.get('t')).toEqual({
      turnId: 't',
      origin: 'prompt',
      state: ENDED,
      itemsBefore: 2,
      itemsAfter: 5,
      facts: { costUsd: 1 },
    });
  });

  it('an older page keeps the live state, brings its own cut above and leaves no cut below', () => {
    const book = new TurnRowBook();
    book.apply({ turnId: 't', origin: 'prompt', state: RUNNING, itemsBefore: 7 });
    book.addHistory([
      { turnId: 's', origin: 'prompt', state: ENDED, itemsBefore: 1 },
      { turnId: 't', origin: 'prompt', state: ENDED, itemsAfter: 3, facts: { durationMs: 9 } },
    ]);
    expect(Object.fromEntries(book.current)).toEqual({
      s: { turnId: 's', origin: 'prompt', state: ENDED, itemsBefore: 1 },
      t: { turnId: 't', origin: 'prompt', state: RUNNING, facts: { durationMs: 9 } },
    });
  });

  it('a page below keeps the held cut above and takes the cut below', () => {
    const book = new TurnRowBook();
    book.addHistory([{ turnId: 't', origin: 'prompt', state: ENDED, itemsBefore: 4, itemsAfter: 6 }]);
    book.addHistory([{ turnId: 't', origin: 'prompt', state: ENDED, itemsBefore: 3, itemsAfter: 2 }], 'below');
    expect(book.current.get('t')).toEqual({
      turnId: 't',
      origin: 'prompt',
      state: ENDED,
      itemsBefore: 4,
      itemsAfter: 2,
    });
  });

  it('changes identity only when something changed', () => {
    const book = new TurnRowBook();
    const empty = book.current;
    book.retain(new Set());
    expect(book.current).toBe(empty);
    book.apply({ turnId: 't', state: RUNNING });
    const one = book.current;
    expect(one).not.toBe(empty);
    expect(book.current).toBe(one);
    book.retain(new Set(['t']));
    expect(book.current).toBe(one);
    book.retain(new Set());
    expect(book.current.size).toBe(0);
  });
});
