/** A replay request that times out: what arrived meanwhile is shown by a full replay, never stored without limit. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ReplayWindow } from '@qlan-ro/mainframe-client-core/controller/acp-replay-window';
import { attachedRig, chunk, holdReplies } from './acp-plane-kit';
import { flushMicrotasks } from './acp-test-kit';

const FULL = { fullReplay: true };
const START = { type: 'start' };

beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => {}));
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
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

it('gives up when every full replay ends only after its request timed out', async () => {
  vi.useFakeTimers();
  const rig = await attachedRig({ settled: true });
  const answers = holdReplies(rig);
  rig.client.emitGap();
  await flushMicrotasks();
  let request = 0;
  for (; request < answers.length && request < 30; request++) {
    await answers[request]!(timedOut());
    rig.complete();
    await vi.advanceTimersByTimeAsync(30_000);
  }

  expect(request).toBeLessThan(30);
  rig.say('live');
  expect(rig.published().slice(-1)[0]).toContain('live');
});

it('stores no frame for a replay nobody will publish', () => {
  const replay = new ReplayWindow({ type: 'start' }, 1, 1);
  replay.hold({ update: chunk('before') });
  replay.abort(timedOut());
  for (let index = 0; index < 1_000; index++) replay.hold({ update: chunk('busy', `${index}`) });
  expect(replay.frames).toEqual([]);
});
