/** When the plane replays again by itself: after a failure, an item it does not know, an unreadable snapshot. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  SNAPSHOT_RETRY_BACKOFF_MS,
  SNAPSHOT_RETRY_LIMIT,
} from '@qlan-ro/mainframe-client-core/controller/acp-snapshot-rejection';
import { attachedRig, chunk, planeRig, STAGED, type PlaneRig } from './acp-plane-kit';
import { CHAT_ID } from './acp-test-kit';

const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms);
let warn: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.useFakeTimers();
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** Every resume is refused until the returned function runs. */
function refuseResumes({ client }: PlaneRig): () => void {
  const { resume } = client;
  client.resume = async (...args) => {
    await resume(...args);
    throw new Error('resume failed');
  };
  return () => void (client.resume = resume);
}

/** Nothing may run before `ms`, and one replay must at `ms`. */
async function expectReplayAfter({ client }: PlaneRig, ms: number): Promise<void> {
  const before = client.resumeCalls.length;
  await advance(ms - 1);
  expect(client.resumeCalls).toHaveLength(before);
  await advance(1);
  expect(client.resumeCalls).toHaveLength(before + 1);
}

it.each<[string, (rig: PlaneRig) => void, (rig: PlaneRig) => () => void]>([
  ['is refused', () => {}, refuseResumes],
  ['the daemon aborts', ({ complete }) => complete(true), () => () => {}],
])('retries a replay that %s after 1s, then 2s, and from 1s again once one succeeded', async (_name, abort, fail) => {
  const rig = await attachedRig();
  let recover = fail(rig);
  rig.client.emitResync(CHAT_ID);
  await advance(0);
  abort(rig);
  await expectReplayAfter(rig, 1_000);
  abort(rig);
  recover();
  await expectReplayAfter(rig, 2_000);
  expect(rig.published()).toEqual([]);
  rig.say('fresh');
  rig.complete();
  await advance(0);
  expect(rig.published()).toEqual([['fresh']]);

  recover = fail(rig);
  rig.client.emitResync(CHAT_ID);
  await advance(0);
  abort(rig);
  await expectReplayAfter(rig, 1_000);
  recover();
});

it('gives up after a minute of failures, until the user wipes or a gap resume gets through', async () => {
  const rig = await attachedRig();
  const resumes = () => rig.client.resumeCalls.length;
  const recover = refuseResumes(rig);

  rig.client.emitResync(CHAT_ID);
  await advance(61_000);
  expect(resumes()).toBe(7);
  expect(warn).toHaveBeenCalledWith(expect.stringContaining(CHAT_ID));
  rig.client.emitResync(CHAT_ID);
  await advance(60_000);
  expect(resumes()).toBe(7);

  // A wipe runs at once, with every retry of its own.
  rig.client.emitTranscriptCleared(CHAT_ID);
  await advance(0);
  expect(resumes()).toBe(8);
  await expectReplayAfter(rig, 1_000);
  await advance(60_000);
  expect(resumes()).toBe(14);

  recover();
  rig.client.emitGap();
  await advance(0);
  rig.complete();
  await advance(0);
  rig.client.emitResync(CHAT_ID);
  await advance(0);
  expect(resumes()).toBe(16);
});

it('still runs the retry it owes after a gap resume, which only replays the tail', async () => {
  const rig = await attachedRig();
  const recover = refuseResumes(rig);
  rig.client.emitResync(CHAT_ID);
  await advance(500);
  recover();
  rig.client.emitGap();
  await advance(0);
  rig.complete();
  expect(rig.client.resumeCalls).toHaveLength(2);

  await expectReplayAfter(rig, 500);
});

it('replays once for an item it does not know, and still does for another much later', async () => {
  const rig = await attachedRig();

  rig.client.emitUpdate(CHAT_ID, chunk('unknown-1'));
  await advance(0);
  rig.complete();
  await advance(60_000);
  expect(rig.client.resumeCalls).toHaveLength(1);

  rig.client.emitUpdate(CHAT_ID, chunk('unknown-2'));
  await advance(0);
  expect(rig.client.resumeCalls).toHaveLength(2);
});

it('replays once per cooldown, however many patches name an item no replay brings, up to every 30s', async () => {
  const rig = await attachedRig();
  rig.client.emitUpdate(CHAT_ID, chunk('unknown'));
  await advance(0);

  for (const cooldown of [2_000, 4_000, 8_000, 16_000, 30_000, 30_000]) {
    rig.complete();
    await advance(0);
    for (let patch = 0; patch < 3; patch++) {
      rig.client.emitUpdate(CHAT_ID, chunk('unknown'));
      await advance(100);
    }
    await expectReplayAfter(rig, cooldown - 300);
  }

  // The daemon's own resync does not wait for the cooldown.
  rig.complete();
  await advance(0);
  const before = rig.client.resumeCalls.length;
  rig.client.emitResync(CHAT_ID);
  await advance(0);
  expect(rig.client.resumeCalls).toHaveLength(before + 1);
});

it.each([
  ['for this chat', CHAT_ID],
  ['that names no session', undefined],
])('drops a replay with an unreadable snapshot message %s, and asks again from the same cursor', async (_name, id) => {
  const rig = planeRig({ ...STAGED, revisionCursors: true });
  rig.client.nextResumeMeta = { itemCount: 3, fullReplay: true, cursor: { epoch: 'e1', revision: 7 } };
  const attached = rig.plane.attach(rig.client).catch(() => undefined);
  await advance(0);
  rig.say('a');
  // Two messages lost from one snapshot: still one retry.
  rig.client.emitSnapshotRejected(id);
  rig.client.emitSnapshotRejected(id);
  rig.say('c');
  rig.complete();
  await attached;
  expect(rig.published()).toEqual([]);

  await expectReplayAfter(rig, SNAPSHOT_RETRY_BACKOFF_MS);
  expect(rig.cursors()).toEqual([{ type: 'start' }, { type: 'start' }]);
  for (const item of ['a', 'b', 'c']) rig.say(item);
  rig.complete();
  expect(rig.published()).toEqual([['a', 'b', 'c']]);
  await advance(SNAPSHOT_RETRY_BACKOFF_MS * 4);
  expect(rig.client.resumeCalls).toHaveLength(2);
});

it('stops asking when every replay carries the same unreadable message, and keeps the transcript', async () => {
  const cursor = { epoch: 'e1', revision: 7 };
  const rig = await attachedRig({ capabilities: { ...STAGED, revisionCursors: true }, cursor });
  rig.client.nextResumeMeta = { cursor: { epoch: 'e1', revision: 9 } };
  rig.client.emitGap();
  for (let served = 0; served < SNAPSHOT_RETRY_LIMIT + 4; served++) {
    await advance(SNAPSHOT_RETRY_BACKOFF_MS * (SNAPSHOT_RETRY_LIMIT + 1));
    if (served >= rig.client.resumeCalls.length) continue;
    rig.client.emitSnapshotRejected(CHAT_ID);
    rig.client.emitSnapshotRejected(CHAT_ID);
    rig.complete();
  }

  expect(rig.cursors()).toEqual(Array(1 + SNAPSHOT_RETRY_LIMIT).fill({ type: 'revision', ...cursor }));
  expect(warn.mock.calls.filter(([line]: unknown[]) => String(line).includes('gave up'))).toHaveLength(1);
  expect(rig.published()).toEqual([]);
  expect(rig.events).not.toContainEqual({ type: 'transcript.cleared' });
});

it('leaves a replay alone when the unreadable message was another chat’s, and an idle chat when it was nobody’s', async () => {
  const rig = planeRig();
  const attached = rig.plane.attach(rig.client);
  await advance(0);
  rig.client.emitSnapshotRejected('another-chat');
  rig.say('a');
  rig.complete();
  await attached;
  expect(rig.published()).toEqual([['a']]);

  rig.client.emitSnapshotRejected(undefined);
  await advance(SNAPSHOT_RETRY_BACKOFF_MS * 4);
  expect(rig.client.resumeCalls).toHaveLength(1);
});
