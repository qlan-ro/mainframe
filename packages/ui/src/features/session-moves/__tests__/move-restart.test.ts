// @vitest-environment jsdom
/** A move that quitting the app cut short settles at the next start. */
import { renderHook } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { BEFORE, connect, disconnect, handOff, MOVED, start, STAYED, TARGETS, wait } from './move-rig';
import type { TwoWorkers } from './two-workers';

vi.mock('../../daemon/use-daemon-registry', async () => (await import('./move-rig')).registry);

let workers: TwoWorkers;
// The first import compiles the whole feature.
beforeAll(async () => void (await start()), 60_000);
beforeEach(() => void (workers = connect()));
afterEach(disconnect);

const quit = () => {
  workers.quit();
  vi.clearAllTimers();
};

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

  it.each([
    ['stage', 'local', 'c1'],
    ['activate', 'studio', 'dest-chat'],
  ])('at %s keeps the unsent message for the chat that goes on', async (step, workerId, chatId) => {
    const app = await start();
    const composer = renderHook(() =>
      app.useOpenComposer(
        'c1',
        () => ({ text: 'one more thing', attachments: [] }),
        () => {},
      ),
    );
    const held = workers.hold(step);
    await handOff(app);
    await held.reached;
    quit();
    composer.unmount();

    const next = await start();
    void next.settleSavedMoves();
    await wait();
    next.setActiveDaemon(TARGETS.find((t) => t.id === workerId)!);
    expect(next.takeStash(chatId)?.text).toBe('one more thing');
  });

  it('keeps an unsent message that no message box shows, and its quotes', async () => {
    const app = await start();
    app.parkText({ workerId: 'local', chatId: 'c1' }, 'typed earlier');
    app.useComposerSegments.getState().append('c1', { quote: 'the total', liveText: 'Two things.' });
    const held = workers.hold('stage');
    await handOff(app);
    await held.reached;
    quit();

    const next = await start();
    void next.settleSavedMoves();
    await wait();
    expect(next.takeStash('c1')?.text).toBe('typed earlier\n\nTwo things.\n\n> the total');
  });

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
