import { describe, expect, it } from 'vitest';
import { startLive } from './fakes';

const WORKING = 'The agent is working on it.';
const steps = (count: number) => `The agent is still working. Steps taken so far: ${count}.`;

describe('progress', () => {
  it('is silent context: as the work starts, and then not on every step', async () => {
    const { target, media, clock } = await startLive();
    target.activity(true);
    target.activity(true, 1);
    target.activity(true, 2);
    await clock.advance(20_000);
    target.activity(true, 3);
    target.activity(true, 4);
    expect(media.live.contents('thinking')).toEqual([WORKING, steps(3)]);
    expect(media.live.contents('commentary')).toEqual([]);
  });

  it('leaves out the steps of the turn before', async () => {
    const { target, media, clock } = await startLive();
    target.activity(true, 5);
    target.activity(false, 5);
    await clock.advance(60_000);
    // The chat counts the old turn until the new message is in it.
    target.activity(true, 5);
    target.activity(true, 0);
    await clock.advance(20_000);
    target.activity(true, 2);
    expect(media.live.contents('thinking')).toEqual([WORKING, WORKING, steps(2)]);
  });

  it('is told again to the session that replaces a lost one', async () => {
    const { target, media, engine } = await startLive();
    target.activity(true, 1);
    media.live.events.lost();
    await engine.resume();
    expect(media.live.contents('thinking')).toEqual([WORKING]);
  });
});
