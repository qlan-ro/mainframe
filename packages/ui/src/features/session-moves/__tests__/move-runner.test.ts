// @vitest-environment jsdom
/** A move runs, stops, is cancelled or is cut short by a restart, and the chat always goes on in exactly one place. */
import { handOff, MINUTE, quit, start, TARGETS, wait, workers } from './move-app';
import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Refusal } from './hand-off-fixtures';
import { MAC, STUDIO } from './two-workers';

const MOVED = { active: ['studio'], spare: 0 };
const STAYED = { active: ['mac'], spare: 0 };

it('moves the chat, lists only the new one and leaves nothing to settle', async () => {
  const app = await start();
  await handOff(app);
  expect(app.shown()).toEqual({ kind: 'moving', phase: 'export' });
  await wait();
  expect(workers.standing()).toEqual(MOVED);
  expect(workers.mac.listed).toBe('dest-chat');
  expect(app.shown()).toBeUndefined();
  expect(app.moveRecords.all()).toEqual([]);
});

const BEFORE = ['export-stream', 'bundle', 'stage'];

describe('a worker that goes offline', () => {
  it.each(BEFORE.flatMap((step) => (['unreached', 'lost'] as const).map((how) => [step, how] as const)))(
    'at %s (%s) leaves the chat here, says why and removes the copy',
    async (step, how) => {
      const app = await start();
      workers.fail(step, how);
      await handOff(app);
      await wait();
      expect(app.shown()).toMatchObject({ kind: 'failed', problem: { title: expect.stringMatching(/is offline/) } });
      expect(workers.standing()).toEqual(STAYED);
      expect(app.moveRecords.all()).toEqual([]);
      expect(app.last()).toBeUndefined();
    },
  );

  it('keeps the copy on record until its worker is back to remove it', async () => {
    const app = await start();
    const stage = workers.hold('stage');
    await handOff(app);
    await stage.reached;
    workers.down.add(STUDIO);
    stage.release();
    await wait(5 * MINUTE);
    expect(app.shown()?.kind).toBe('failed');
    expect(workers.standing()).toEqual({ active: ['mac'], spare: 1 });
    workers.down.clear();
    await wait();
    expect(workers.standing()).toEqual(STAYED);
    expect(app.moveRecords.all()).toEqual([]);
  });

  it.each([
    ['did commit', 'lost', MOVED],
    ['never got it', 'unreached', STAYED],
  ] as const)('with the answer to the commit is asked until it says that it %s', async (_, how, end) => {
    const app = await start();
    workers.fail('commit', how);
    const commit = workers.hold('commit');
    await handOff(app);
    await commit.reached;
    const resolve = workers.hold('move');
    commit.release();
    await resolve.reached;
    workers.down.add(MAC);
    resolve.release();
    await wait(5 * MINUTE);
    expect(app.shown()).toEqual({ kind: 'checking' });
    expect(workers.log).not.toContain('studio discard');
    expect(workers.log).not.toContain('studio activate');
    workers.down.clear();
    await wait();
    expect(workers.standing()).toEqual(end);
    expect(app.shown()?.kind).toBe(end === STAYED ? 'failed' : undefined);
  });

  it.each(['activate', 'arrived'])('at %s after the commit is tried again until the chat is there', async (step) => {
    const app = await start();
    workers.fail(step, 'unreached', 'lost', 'unreached');
    await handOff(app);
    await wait(1000);
    expect(app.shown()).toEqual({ kind: 'arriving', waiting: true });
    await wait(5 * MINUTE);
    expect(workers.standing()).toEqual(MOVED);
    expect(workers.mac.listed).toBe('dest-chat');
    expect(app.shown()).toBeUndefined();
  });
});

describe('cancel', () => {
  it.each(BEFORE)('at %s gives the chat back at once and never commits', async (step) => {
    const app = await start();
    const held = workers.hold(step);
    const moveId = await handOff(app);
    await held.reached;
    expect(app.cancelMove(moveId)).toBe(true);
    expect(app.shown()).toBeUndefined();
    held.release();
    await wait();
    expect(workers.log).not.toContain('mac commit');
    expect(workers.standing()).toEqual(STAYED);
    expect(app.moveRecords.all()).toEqual([]);
  });

  it('is too late once the commit is on its way', async () => {
    const app = await start();
    const commit = workers.hold('commit');
    const moveId = await handOff(app);
    await commit.reached;
    expect(app.cancelMove(moveId)).toBe(false);
    commit.release();
    await wait();
    expect(workers.standing()).toEqual(MOVED);
  });

  it('leaves a second move of the same chat alone', async () => {
    const app = await start();
    const held = workers.hold('stage');
    const first = await handOff(app);
    await held.reached;
    app.cancelMove(first);
    const second = await handOff(app);
    held.release();
    await wait();
    expect(second).not.toBe(first);
    expect(workers.mac.link?.moveId).toBe(second);
    expect(workers.standing()).toEqual(MOVED);
  });
});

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
});

it.each([...BEFORE, 'commit', 'activate', 'arrived'])(
  'finishes on both its workers when another one becomes active at %s',
  async (step) => {
    const app = await start();
    const held = workers.hold(step);
    await handOff(app);
    await held.reached;
    app.setActiveDaemon(TARGETS[2]!);
    held.release();
    await wait();
    expect(workers.standing()).toEqual(MOVED);
    expect(workers.mac.listed).toBe('dest-chat');
    expect(app.getActiveDaemon().id).toBe('den');
  },
);

it('moves nothing when a message from the phone arrives while the chat is copied', async () => {
  const app = await start();
  const stage = workers.hold('stage');
  await handOff(app);
  await stage.reached;
  workers.mac.updatedAt = 't2';
  stage.release();
  await wait();
  expect(app.shown()).toMatchObject({ kind: 'failed', problem: { title: 'The source changed since review' } });
  expect(workers.standing()).toEqual(STAYED);
});

it('waits for the person when files changed there before the chat opened', async () => {
  const app = await start();
  workers.fail('activate', new Refusal(409, 'The files changed'));
  await handOff(app);
  await wait(5 * MINUTE);
  expect(app.shown()).toMatchObject({ kind: 'held', problem: { title: expect.stringMatching(/files changed/) } });
  expect(workers.log.filter((step) => step === 'studio activate')).toHaveLength(1);
  expect(workers.standing().active).toEqual([]);
  expect(app.moveRecords.all()).toMatchObject([{ phase: 'committed' }]);
});

it('remembers the worker for next time only once the chat moved', async () => {
  const app = await start();
  const commit = workers.hold('commit');
  await handOff(app);
  await commit.reached;
  expect(app.last()).toBeUndefined();
  commit.release();
  await wait();
  expect(app.last()).toBe('studio');
});
