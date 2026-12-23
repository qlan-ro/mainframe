/**
 * Replays over the plane, in the order ACP sends them: history, `replay_complete`, then the reply.
 * A full replay is staged off screen and published at its reply, and windows close oldest first
 * whatever else happens meanwhile.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ReplayWindow } from '@qlan-ro/mainframe-client-core/controller/acp-replay-window';
import { AcpTranscriptStore } from '@qlan-ro/mainframe-client-core/controller/acp-transcript-store';
import { attachedRig, chunk, holdReplies, overlapping, planeRig, type PlaneRig } from './acp-plane-kit';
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
  // The wipe's own replay goes out at once, queued behind the overtaken one.
  expect(rig.client.resumeCalls).toHaveLength(2);

  // The overtaken replay ends and publishes nothing; a resync adds no third.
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
  await flushMicrotasks();
  rig.complete();
  await answers[1]!(FULL);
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

const timedOut = () => Object.assign(new Error('request timed out'), { code: -32000 });

it('asks for a full replay when a catch-up times out, and shows what arrived meanwhile', async () => {
  const rig = await attachedRig({ settled: true });
  const answers = holdReplies(rig);
  rig.client.emitGap();
  await flushMicrotasks();

  rig.say('during');
  await answers[0]!(timedOut());

  expect(rig.cursors().slice(1)).toEqual([START]);
  for (const id of ['base', 'during', 'after']) rig.say(id);
  rig.complete();
  await answers[1]!(FULL);
  expect(rig.published().slice(-1)).toEqual([['base', 'during', 'after']]);
});

it('replays again when a replay it had given up on ends after all', async () => {
  vi.useFakeTimers();
  const rig = await attachedRig({ settled: true });
  const answers = holdReplies(rig);
  rig.client.emitGap();
  await flushMicrotasks();
  // The catch-up and every retry of the full replay time out, until the client gives up.
  for (let request = 0; request < answers.length; request++) {
    await answers[request]!(timedOut());
    await vi.advanceTimersByTimeAsync(30_000);
  }
  const requests = answers.length;

  rig.say('late');
  expect(rig.published()).toEqual([]);

  rig.complete();
  await flushMicrotasks();
  expect(answers).toHaveLength(requests + 1);
  rig.say('late');
  rig.complete();
  await answers[requests]!(FULL);
  expect(rig.published()).toEqual([['late']]);
});

it('stores no frame for a replay nobody will publish', () => {
  const replay = new ReplayWindow({ type: 'start' }, 1, 1);
  replay.hold({ update: chunk('before') });
  replay.abort(timedOut());
  for (let index = 0; index < 1_000; index++) replay.hold({ update: chunk('busy', `${index}`) });
  expect(replay.frames).toEqual([]);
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

  // A stray marker afterwards changes nothing.
  rig.complete();
  expect(rig.published()).toHaveLength(1);
});

it('prompts over a new connection only once its catch-up made the session active, then shows the turn live', async () => {
  const rig = await attachedRig({ settled: true });
  await resync(rig);
  rig.client.bumpConnectionGenerationSilently();
  rig.client.nextResumeMeta = undefined;

  const sent = rig.plane.sendPrompt('hello', {}, 'key-1');
  await flushMicrotasks();
  expect(rig.client.promptCalls).toEqual([]);
  expect(rig.cursors().slice(-1)).toEqual([{ type: '_mainframe.dev/item', itemId: 'base' }]);
  rig.complete();
  await sent;
  expect(rig.client.promptCalls.map(({ text }) => text)).toEqual(['hello']);
  rig.say('answer');

  expect(rig.published().slice(-1)).toEqual([['base', 'answer']]);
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

it('keeps two overlapping full replays apart: items, run state and cursor', async () => {
  const rig = await attachedRig({ ids: [] });
  const answers = await overlapping(rig);

  rig.say('a-1');
  rig.say('a-2');
  rig.turn('idle');
  rig.complete();
  await answers[0]!();
  rig.say('b-1');
  rig.turn('running');
  rig.complete();
  await answers[1]!();

  expect(rig.published()).toEqual([['a-1', 'a-2'], ['b-1']]);
  expect(rig.events).toContainEqual({ type: 'run.started', replayed: true });
  // Only the first said the turn was over.
  rig.client.emitGap();
  await flushMicrotasks();
  expect(rig.cursors().slice(-1)).toEqual([{ type: '_mainframe.dev/item', itemId: 'a-2' }]);
});

it('publishes the second of two overlapping replays when the first is refused', async () => {
  const rig = await attachedRig({ ids: [] });
  const answers = await overlapping(rig);

  rig.say('a-1');
  await answers[0]!(new Error('refused'));
  expect(rig.published()).toEqual([]);
  rig.say('b-1');
  rig.complete();
  await answers[1]!();

  expect(rig.published()).toEqual([['b-1']]);
});

it('stays unattached, and asks for no repair, until every resume in flight has closed', async () => {
  const rig = await attachedRig({ settled: true });
  const answers = await overlapping(rig);
  rig.complete();
  await answers[0]!();

  rig.client.emitUpdate(CHAT_ID, chunk('never-created'));
  await flushMicrotasks();
  expect(rig.client.resumeCalls).toHaveLength(2);
  expect(rig.plane.isAttached).toBe(false);

  rig.complete();
  await answers[1]!();
  expect(rig.plane.isAttached).toBe(true);
  expect(rig.client.resumeCalls).toHaveLength(2);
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
