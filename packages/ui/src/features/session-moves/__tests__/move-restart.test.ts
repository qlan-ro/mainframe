// @vitest-environment jsdom
/** A move that quitting the app cut short settles at the next start. */
import { BEFORE, handOff, MOVED, quit, start, STAYED, wait, workers } from './move-app';
import { describe, expect, it } from 'vitest';

describe('quitting the app', () => {
  it.each([
    ...BEFORE.flatMap((step) => [
      [step, 'before', STAYED],
      [step, 'after', STAYED],
    ]),
    ['commit', 'before', STAYED],
    ['commit', 'after', MOVED],
    ['activate', 'before', MOVED],
    ['activate', 'after', MOVED],
    ['arrived', 'before', MOVED],
    ['arrived', 'after', MOVED],
  ] as [string, 'before' | 'after', typeof MOVED][])(
    'at %s, %s the worker got it, settles at the next start',
    async (step, when, end) => {
      const app = await start();
      const held = workers.hold(step);
      await handOff(app);
      await held.reached;
      if (when === 'before') workers.fail(step, 'unreached');
      quit();
      held.release();
      await wait(1000);

      const next = await start();
      void next.settleSavedMoves();
      await wait();
      expect(workers.standing()).toEqual(end);
      expect(next.moveRecords.all()).toEqual([]);
      expect(next.shown()?.kind).toBe(end === STAYED ? 'failed' : undefined);
      expect(next.last()).toBe(end === MOVED ? 'studio' : undefined);
    },
  );

  it.each(['stage', 'commit'])('at %s starts again with the provider and without the files left out', async (step) => {
    const app = await start();
    const held = workers.hold(step);
    await handOff(app, ['.env']);
    await held.reached;
    workers.fail(step, 'unreached');
    quit();
    held.release();
    await wait(1000);

    const next = await start();
    void next.settleSavedMoves();
    await wait();
    expect(next.shown()).toMatchObject({
      kind: 'failed',
      again: { workerId: 'studio', projectId: 'p9', adapterId: 'claude', leftOut: ['.env'] },
    });
  });

  it.each(['stage', 'commit'])('at %s says once that a chat deleted since can’t move', async (step) => {
    const app = await start();
    const held = workers.hold(step);
    await handOff(app);
    await held.reached;
    quit();
    workers.mac.deleted = true;

    const next = await start();
    void next.settleSavedMoves();
    await wait();
    expect(next.shown()?.kind).toBe('failed');
    quit();
    const later = await start();
    void later.settleSavedMoves();
    await wait();
    expect(later.shown()).toBeUndefined();
    // Once a commit may have arrived, the copy may be all that is left of the chat.
    expect(workers.standing().spare).toBe(step === 'commit' ? 1 : 0);
  });
});
