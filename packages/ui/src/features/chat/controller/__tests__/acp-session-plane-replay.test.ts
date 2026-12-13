/**
 * Replays over the plane: a full one is staged off screen and published at its marker, a cursor one
 * applies as it arrives, and windows close oldest first whatever else happens meanwhile.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AcpTranscriptStore } from '@qlan-ro/mainframe-client-core/controller/acp-transcript-store';
import { attachedRig, chunk, holdReplies, planeRig, type PlaneRig } from './acp-plane-kit';
import { CHAT_ID, flushMicrotasks } from './acp-test-kit';

const FULL = { fullReplay: true };
const START = { type: 'start' };
let warn: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function resync(rig: PlaneRig, itemCount?: number): Promise<void> {
  rig.client.nextResumeMeta = { ...FULL, itemCount };
  rig.client.emitResync(CHAT_ID);
  await flushMicrotasks();
}

it('keeps the visible transcript until a full replay closes, then publishes it once', async () => {
  const rig = await attachedRig({ ids: ['old-1', 'old-2'] });

  await resync(rig, 3);
  rig.say('new-1');
  rig.client.emitResync(CHAT_ID);
  await flushMicrotasks();
  rig.say('new-2');
  expect(rig.published()).toEqual([]);
  expect(rig.events).not.toContainEqual({ type: 'transcript.cleared' });
  expect(rig.cursors()).toEqual([START]);

  // One item short of the count: published all the same.
  rig.complete();
  expect(rig.published()).toEqual([['new-1', 'new-2']]);
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('itemCount mismatch'));

  // Live from here on: replayed parts carry a status, this one none.
  rig.say('live');
  expect(rig.published().slice(-1)).toEqual([['new-1', 'new-2', 'live']]);
  expect(rig.part('new-1').status).toEqual({ type: 'complete' });
  expect(rig.part('live').status).toBeUndefined();
});

it('gives up an attach that a resync overtakes, and replays again one second later', async () => {
  vi.useFakeTimers();
  const rig = planeRig();
  const attached = expect(rig.plane.attach(rig.client)).rejects.toThrow();
  await flushMicrotasks();

  rig.client.emitResync(CHAT_ID);
  await vi.advanceTimersByTimeAsync(999);
  expect(rig.client.resumeCalls).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(rig.client.resumeCalls).toHaveLength(2);
  expect(rig.published()).toEqual([]);
  await attached;
});

it('wipes at once, even during a replay, and replays what is left once', async () => {
  const rig = await attachedRig();
  await resync(rig);
  rig.say('stale');

  rig.client.emitTranscriptCleared(CHAT_ID);
  rig.client.emitTranscriptCleared(CHAT_ID);
  await flushMicrotasks();
  expect(rig.events).toContainEqual({ type: 'transcript.cleared' });
  expect(rig.client.resumeCalls).toHaveLength(1);

  // The overtaken replay ends: the wipe's own can start, and a resync adds none to it.
  rig.complete();
  await flushMicrotasks();
  rig.client.emitResync(CHAT_ID);
  await flushMicrotasks();
  expect(rig.client.resumeCalls).toHaveLength(2);
  rig.say('left');
  rig.complete();
  await flushMicrotasks();

  expect(rig.published()).toEqual([['left']]);
  expect(rig.client.resumeCalls).toHaveLength(2);
});

it('does not bring wiped items back for a chat left before the wipe could replay', async () => {
  const rig = await attachedRig({ settled: true });
  const answers = holdReplies(rig);
  rig.client.emitResync(CHAT_ID);
  await flushMicrotasks();
  rig.client.emitTranscriptCleared(CHAT_ID);
  rig.plane.detach();
  await answers[0]!(FULL);

  const back = rig.plane.reactivate(rig.client);
  await answers[1]!(FULL);
  rig.complete();
  await back;
  expect(rig.cursors()).toEqual([START, START]);
  expect(rig.published().slice(-1)).toEqual([[]]);

  // Nothing was left waiting for the abandoned replay.
  rig.client.emitResync(CHAT_ID);
  await flushMicrotasks();
  expect(rig.client.resumeCalls).toHaveLength(3);
});

it('absorbs a replay interrupted by a gap on the same connection, marker included', async () => {
  const rig = await attachedRig();
  await resync(rig);
  rig.say('stale-1');
  rig.client.emitGap();
  await flushMicrotasks();

  rig.say('stale-2');
  rig.complete();

  expect(rig.published()).toEqual([]);
  expect(warn).not.toHaveBeenCalled();
});

it.each<[string, (rig: PlaneRig) => void]>([
  ['reconnect', ({ client }) => client.emitReconnect()],
  [
    'reconnect another chat noticed first',
    ({ client, plane }) => {
      client.bumpConnectionGenerationSilently();
      void plane.reattach();
    },
  ],
])('drops the replay a dead socket was sending on a %s', async (_name, reconnect) => {
  const rig = await attachedRig();
  await resync(rig);
  rig.say('lost');
  reconnect(rig);
  await flushMicrotasks();

  rig.say('resent');
  rig.complete();
  expect(rig.published()).toEqual([['resent']]);

  rig.complete();
  expect(rig.published()).toHaveLength(1);
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('no open window'));
});

it('shows a turn sent over a new connection at once, not inside the dead one’s replay', async () => {
  const rig = await attachedRig();
  await resync(rig);
  rig.client.bumpConnectionGenerationSilently();

  rig.plane.sendPrompt('hello', {}, 'key-1');
  rig.say('answer');
  rig.complete();

  expect(rig.published()).toEqual([['base', 'answer']]);
});

it.each(['detach', 'dispose'] as const)('hears no marker after %s', async (leave) => {
  const rig = await attachedRig();
  await resync(rig);
  rig.say('late');
  rig.plane[leave]();

  rig.complete();

  expect(rig.published()).toEqual([]);
  expect(warn).not.toHaveBeenCalled();
});

/** Two gap resumes in flight together, answered in order. */
async function overlapping(rig: PlaneRig, first: object | undefined, second: object | undefined): Promise<void> {
  const answers = holdReplies(rig);
  rig.client.emitGap();
  rig.client.emitGap();
  await answers[0]!(first);
  await answers[1]!(second);
}

it('keeps two overlapping full replays apart: items, run state and cursor', async () => {
  const rig = await attachedRig({ ids: [] });
  await overlapping(rig, undefined, undefined);

  rig.say('a-1');
  rig.say('a-2');
  rig.turn('idle');
  rig.complete();
  rig.say('b-1');
  rig.turn('running');
  rig.complete();
  await flushMicrotasks();

  expect(rig.published()).toEqual([['a-1', 'a-2'], ['b-1']]);
  expect(rig.events).toContainEqual({ type: 'run.started', replayed: true });
  // Only the first said the turn was over.
  rig.client.emitGap();
  await flushMicrotasks();
  expect(rig.cursors().slice(-1)).toEqual([{ type: 'item', itemId: 'a-2' }]);
});

it('publishes the second of two overlapping replays when the first is aborted', async () => {
  const rig = await attachedRig({ ids: [] });
  await overlapping(rig, undefined, undefined);

  rig.say('a-1');
  rig.complete(true);
  expect(rig.published()).toEqual([]);
  rig.say('b-1');
  rig.complete();

  expect(rig.published()).toEqual([['b-1']]);
});

it('applies a cursor replay as it arrives, ahead of a full one that stays staged', async () => {
  const rig = await attachedRig({ settled: true });
  await overlapping(rig, undefined, FULL);

  rig.say('tail');
  expect(rig.published()).toEqual([['base', 'tail']]);
  expect(rig.part('tail').status).toEqual({ type: 'complete' });
  rig.complete();
  rig.say('whole');
  expect(rig.published()).toHaveLength(1);

  rig.complete();
  expect(rig.published().slice(1)).toEqual([['whole']]);
});

it('applies a cursor replay onto the full one published before it', async () => {
  const rig = await attachedRig({ settled: true });
  await overlapping(rig, FULL, undefined);

  rig.say('whole');
  expect(rig.published()).toEqual([]);
  rig.complete();
  rig.say('tail');
  expect(rig.published()).toEqual([['whole'], ['whole', 'tail']]);
  expect(rig.part('tail').status).toEqual({ type: 'complete' });

  rig.complete();
  rig.say('live');
  expect(rig.part('live').status).toBeUndefined();
});

it('stays unattached, and asks for no repair, until every resume in flight has closed', async () => {
  const rig = await attachedRig({ settled: true });
  const answers = holdReplies(rig);
  rig.client.emitGap();
  rig.client.emitGap();
  await answers[0]!();
  rig.complete();
  await flushMicrotasks();

  rig.client.emitUpdate(CHAT_ID, chunk('never-created'));
  await flushMicrotasks();
  expect(rig.client.resumeCalls).toHaveLength(2);
  expect(rig.plane.isAttached).toBe(false);

  await answers[1]!();
  rig.complete();
  await flushMicrotasks();
  expect(rig.plane.isAttached).toBe(true);
});

it('does not start a run the dead connection reported once the new one is confirmed', async () => {
  const rig = await attachedRig({ settled: true });
  rig.client.emitGap();
  await flushMicrotasks();
  rig.turn('running');
  rig.client.emitReconnect();
  await flushMicrotasks();

  rig.complete();
  await flushMicrotasks();

  expect(rig.plane.isAttached).toBe(true);
  expect(rig.events).not.toContainEqual(expect.objectContaining({ type: 'run.started' }));
});

it('publishes a stage once, and never after it was discarded', () => {
  const store = new AcpTranscriptStore(() => ({ strictCreation: true }));
  const published = store.openStage(true);
  const discarded = store.openStage(true);
  store.discard(discarded);

  expect(store.publish(discarded)).toBeNull();
  expect(store.publish(published)).toEqual([]);
  store.discard(published);
  expect(published.status).toBe('published');
  expect(store.publish(published)).toBeNull();
});
