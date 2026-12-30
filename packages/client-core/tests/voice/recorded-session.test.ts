import { expect, it } from 'vitest';
import { startLive } from './fakes';

/** Messages of real `gpt-live-1.2` sessions, December 2026, with their own timings. */
type Words = readonly [text: string, startMs: number, endMs: number];
const heard = ([delta, start_ms, end_ms]: Words) => ({
  type: 'session.input_transcript.delta',
  event_id: `event_in_${start_ms}_${delta}`,
  delta,
  start_ms,
  end_ms,
});
const said = ([delta, start_ms, end_ms]: Words) => ({
  type: 'session.output_transcript.delta',
  event_id: `event_out_${start_ms}_${delta}`,
  delta,
  start_ms,
  end_ms,
});
const delegated = (id: string, offset_ms: number) => ({
  type: 'session.delegation.created',
  event_id: `event_${id}`,
  offset_ms,
  delegation: { id, type: 'delegation', target: 'client' },
});

async function replay(messages: readonly object[]) {
  const live = await startLive();
  for (const message of messages) live.media.live.events.message(message);
  await live.clock.advance(1_000);
  return live;
}

it('writes a request as the person said it, though each mark comes on its own', async () => {
  const { target, media, clock } = await replay([
    heard([' Yes', 31_800, 32_000]),
    heard([',', 32_000, 32_200]),
    heard([' fix', 32_400, 32_800]),
    heard([' both', 32_800, 33_000]),
    heard([' ', 33_000, 33_200]),
    heard([' of them', 33_200, 33_600]),
    delegated('item_1', 33_600),
    heard(['.', 33_800, 33_900]),
  ]);
  media.live.events.message(heard([' Now push', 46_800, 47_200]));
  media.live.events.message(heard([' it', 47_200, 47_400]));
  media.live.events.message(heard([' ', 47_400, 47_600]));
  media.live.events.message(heard(['.', 47_600, 47_800]));
  media.live.events.message(delegated('item_2', 48_200));
  await clock.advance(1_000);
  expect(target.sent.map(({ text }) => text)).toEqual(['Yes, fix both of them', 'Now push it.']);
});

it('says nothing when a session ran out of room for an answer', async () => {
  const { engine, media } = await replay([]);
  media.live.fail('context_injection_incomplete');
  expect(engine.getSnapshot()).toMatchObject({ phase: 'listening', notice: null });
});

it('takes an expired session for a lost connection, not for the session limit', async () => {
  const { engine } = await replay([
    said([' The checkout tests ran', 10_400, 11_600]),
    { type: 'session.closed', event_id: 'event_end', reason: 'expired', session: { status: 'closed' } },
  ]);
  expect(engine.getSnapshot().phase).toBe('lost-connection');
});
