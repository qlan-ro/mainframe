/** Where a resume asks to replay from, where a cursor replay lands, what an empty reply may erase, and the turn rows a replay carries. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { TurnRowInfo } from '@qlan-ro/mainframe-client-core';
import type { MainframeCapabilities } from '@qlan-ro/mainframe-types';
import type { ReplayCursor } from '../../../../lib/daemon/acp-client';
import { attachedRig, chunk, overlapping, planeRig, STAGED, type PlaneRig } from './acp-plane-kit';
import { CHAT_ID, flushMicrotasks, type FakeAcpClient } from './acp-test-kit';

const START: ReplayCursor = { type: 'start' };
const revision = (number: number) => ({ epoch: 'e1', revision: number });
const REVISED = { capabilities: { ...STAGED, revisionCursors: true }, cursor: revision(1) };

beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => {}));
afterEach(() => void vi.restoreAllMocks());

/** One replay: what asks for it, what arrives before its reply, and whether the daemon refuses it. */
async function replay(
  rig: PlaneRig,
  ask: (client: FakeAcpClient) => void,
  opts: { reply?: FakeAcpClient['nextResumeMeta']; during?: () => void; refused?: boolean } = {},
): Promise<void> {
  rig.client.nextResumeMeta = opts.reply;
  ask(rig.client);
  await flushMicrotasks();
  opts.during?.();
  if (opts.refused) rig.client.refuseResume(CHAT_ID);
  else rig.complete();
  await flushMicrotasks();
  rig.client.nextResumeMeta = undefined;
}
const resync = (client: FakeAcpClient) => client.emitResync(CHAT_ID);
const gap = (client: FakeAcpClient) => client.emitGap();
const FULL = { fullReplay: true };
/** The frames of a replayed turn that added `new`. */
const turnFrames = (rig: PlaneRig, state: 'running' | 'idle') => () => {
  rig.say('new');
  rig.turn(state);
};

it.each<[string, Parameters<typeof attachedRig>[0], (rig: PlaneRig) => unknown, ReplayCursor]>([
  ['the start, with no turn over', { capabilities: null }, () => {}, START],
  [
    'a live turn’s last item',
    { capabilities: null },
    (rig) => rig.turn('idle'),
    { type: '_mainframe.dev/item', itemId: 'base' },
  ],
  [
    'the last item a replay of an idle chat published',
    {},
    (rig) => replay(rig, resync, { reply: FULL, during: turnFrames(rig, 'idle') }),
    { type: '_mainframe.dev/item', itemId: 'new' },
  ],
  [
    'the start, when the replay was of a running turn',
    {},
    (rig) => replay(rig, resync, { reply: FULL, during: turnFrames(rig, 'running') }),
    START,
  ],
  ['the revision the daemon gave', REVISED, () => {}, { type: '_mainframe.dev/revision', ...revision(1) }],
  [
    'the revision it announced since',
    REVISED,
    (rig) => rig.client.emitCursor(CHAT_ID, revision(4)),
    { type: '_mainframe.dev/revision', ...revision(4) },
  ],
  [
    'the reply’s revision, not one announced during its replay',
    REVISED,
    (rig) =>
      replay(rig, gap, {
        reply: { cursor: revision(2) },
        during: () => rig.client.emitCursor(CHAT_ID, revision(9)),
      }),
    { type: '_mainframe.dev/revision', ...revision(2) },
  ],
  [
    'the old revision after a refused replay',
    REVISED,
    (rig) => replay(rig, gap, { reply: { cursor: revision(50) }, refused: true }),
    { type: '_mainframe.dev/revision', ...revision(1) },
  ],
  [
    'the start after a refused resync',
    REVISED,
    (rig) => replay(rig, resync, { reply: { ...FULL, cursor: revision(99) }, refused: true }),
    START,
  ],
  [
    'the start after a wipe',
    REVISED,
    (rig) => replay(rig, (client) => client.emitTranscriptCleared(CHAT_ID), { reply: { ...FULL, itemCount: 0 } }),
    START,
  ],
  [
    'the start after an item it did not know',
    REVISED,
    (rig) => replay(rig, (client) => client.emitUpdate(CHAT_ID, chunk('unknown')), { reply: FULL }),
    START,
  ],
])('resumes from %s, after a gap and on coming back', async (_name, options, act, expected) => {
  const rig = await attachedRig(options);
  await act(rig);

  await replay(rig, gap);
  expect(rig.cursors().slice(-1)).toEqual([expected]);

  rig.plane.detach();
  const asked = rig.client.resumeCalls.length;
  await replay(rig, (client) => void rig.plane.reactivate(client));
  expect(rig.cursors().slice(asked)).toEqual([expected]);
  rig.plane.dispose();
});

it('replaces an item an incremental replay sends again, in place', async () => {
  const rig = await attachedRig({ ...REVISED, ids: ['first', 'second'] });

  await replay(rig, gap, { reply: { cursor: revision(2) }, during: () => rig.say('first', 'edited text') });

  expect(rig.published().slice(-1)).toEqual([['first', 'second']]);
  expect(rig.part('first').text).toBe('edited text');
});

const EMPTY = { ...FULL, itemCount: 0 };
/** What an empty reply to each of these does to a transcript that holds `base`. */
async function emptied(
  ask: (rig: PlaneRig) => void,
  capabilities: MainframeCapabilities | null = null,
): Promise<PlaneRig> {
  const rig = await attachedRig({ capabilities });
  await replay(rig, () => ask(rig), { reply: EMPTY });
  return rig;
}
const attach = ({ plane, client }: PlaneRig) => void plane.attach(client);

it.each<[string, () => Promise<PlaneRig>, boolean, string[]]>([
  ['refuses to empty a transcript on attach', () => emptied(attach, STAGED), true, ['base', 'next']],
  ['refuses the same from a daemon without markers', () => emptied(attach), true, ['base', 'next']],
  ['empties it when the daemon wiped the chat', () => emptied(({ plane }) => void plane.reattach()), false, ['next']],
  [
    'takes an empty first attach',
    async () => {
      const rig = planeRig(null);
      await replay(rig, () => attach(rig), { reply: EMPTY });
      return rig;
    },
    false,
    ['next'],
  ],
  [
    'refuses one on a gap, though the first attach had failed',
    async () => {
      const rig = planeRig(null);
      const { resume } = rig.client;
      rig.client.resume = () => Promise.reject(new Error('resume failed'));
      await expect(rig.plane.attach(rig.client)).rejects.toThrow('resume failed');
      rig.client.resume = resume;
      await replay(rig, resync);
      rig.say('base');
      await replay(rig, gap, { reply: EMPTY });
      return rig;
    },
    true,
    ['base', 'next'],
  ],
])('%s', async (_name, arrange, refused, remaining) => {
  const rig = await arrange();

  expect(rig.events.some(({ type }) => type === 'history.refresh.refused')).toBe(refused);
  rig.say('next');
  expect(rig.published().slice(-1)).toEqual([remaining]);
});

it('publishes a replay’s turn rows with its items, updates them live, and forgets them on a wipe', async () => {
  const running = { phase: 'running', needsYou: false } as const;
  const ended = { phase: 'ended', end: 'finished', needsYou: false } as const;
  const rig = await attachedRig({ ids: [], capabilities: { ...STAGED, turnRows: true } });
  const row = (info: TurnRowInfo) => rig.client.emitTurnRow(CHAT_ID, info);
  const turnRows = () =>
    rig.events
      .flatMap((event) => ('turnRows' in event && event.turnRows ? [Object.fromEntries(event.turnRows)] : []))
      .slice(-1)[0];

  await replay(rig, resync, {
    reply: FULL,
    during: () => {
      row({ turnId: 'turn:a', origin: 'prompt', state: ended, itemsBefore: 4 });
      rig.say('a1', 'a1', { turn: { id: 'turn:a', part: 0, role: 'answer' } });
      row({ turnId: 'turn:b', origin: 'prompt', state: running, facts: { costUsd: 0.5 } });
      row({ turnId: 'turn:b', origin: 'prompt', state: running, continued: true });
      expect(turnRows()).toBeUndefined();
    },
  });
  const turnA = { turnId: 'turn:a', origin: 'prompt', state: ended, itemsBefore: 4 };
  const turnB = { turnId: 'turn:b', origin: 'prompt', state: running, facts: { costUsd: 0.5 } };
  expect(turnRows()).toEqual({ 'turn:a': turnA, 'turn:b': turnB });

  row({ turnId: 'turn:b', state: ended });
  expect(turnRows()).toEqual({ 'turn:a': turnA, 'turn:b': { ...turnB, state: ended } });

  const heard = rig.events.filter((event) => 'turnRows' in event).length;
  const during = () => row({ turnId: 'turn:lost', origin: 'prompt', state: running });
  await replay(rig, gap, { reply: FULL, during, refused: true });
  expect(rig.events.filter((event) => 'turnRows' in event)).toHaveLength(heard);

  rig.client.emitTranscriptCleared(CHAT_ID);
  row({ turnId: 'turn:c', state: running });
  expect(turnRows()).toEqual({ 'turn:c': { turnId: 'turn:c', state: running } });
});

it('applies a cursor replay onto the visible transcript at its reply, ahead of a full one that stays staged', async () => {
  const rig = await attachedRig({ settled: true });
  const answers = await overlapping(rig);

  rig.say('tail');
  rig.complete();
  expect(rig.published()).toEqual([]);
  await answers[0]!();
  expect(rig.published()).toEqual([['base', 'tail']]);
  expect(rig.part('tail').status).toEqual({ type: 'complete' });
  rig.say('whole');
  rig.complete();
  expect(rig.published()).toHaveLength(1);

  await answers[1]!(FULL);
  expect(rig.published().slice(1)).toEqual([['whole']]);
});

it('applies a cursor replay onto the full one published before it', async () => {
  const rig = await attachedRig({ settled: true });
  const answers = await overlapping(rig);

  rig.say('whole');
  rig.complete();
  expect(rig.published()).toEqual([]);
  await answers[0]!(FULL);
  rig.say('tail');
  rig.complete();
  await answers[1]!();
  expect(rig.published()).toEqual([['whole'], ['whole', 'tail']]);
  expect(rig.part('tail').status).toEqual({ type: 'complete' });

  rig.say('live');
  expect(rig.part('live').status).toBeUndefined();
});
