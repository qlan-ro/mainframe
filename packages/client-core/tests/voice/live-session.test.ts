import { describe, expect, it } from 'vitest';
import { ApiRequestError } from '../../src/api/http';
import { NEEDS_YOU, NOT_SENT } from '../../src/voice/driver';
import { MicrophoneDenied } from '../../src/voice/ports';
import { createHarness, settle, startLive } from './fakes';

const MINUTE = 60_000;

describe('replies', () => {
  it('says finished paragraphs once, tied to their request', async () => {
    const { target, media, ask } = await startLive();
    await ask('status', 'del_1', 1_000);
    target.reply('All green.\n\nNow the', { done: false });
    target.reply('All green.\n\nNow the docs.', { done: true });
    target.reply('All green.\n\nNow the docs.', { done: true });
    const said = media.live.sent.filter(({ type }) => type === 'session.commentary.append');
    expect(said).toEqual([
      { type: 'session.commentary.append', content: 'All green.', delegation_id: 'del_1' },
      { type: 'session.commentary.append', content: 'Now the docs.', delegation_id: 'del_1' },
    ]);
  });

  it('gives progress as silent context, not on every step', async () => {
    const { target, media, clock } = await startLive();
    target.activity(true, 1);
    target.activity(true, 2);
    await clock.advance(20_000);
    target.activity(true, 3);
    expect(media.live.contents('thinking')).toEqual([
      'The agent is still working. Steps taken so far: 1.',
      'The agent is still working. Steps taken so far: 3.',
    ]);
    expect(media.live.contents('commentary')).toEqual([]);
  });
});

describe('interrupting', () => {
  it('stops the sound and not the work', async () => {
    const { target, media, engine, ask } = await startLive();
    await ask('status', 'del_1', 1_000);
    media.live.events.speaking(true);
    expect(engine.getSnapshot().phase).toBe('speaking');
    engine.interrupt();
    target.reply('A long answer.');
    expect(media.live.playbackStops).toBe(1);
    expect(target.stops).toBe(0);
    expect(media.live.contents('commentary')).toEqual([]);
    expect(media.live.contents('thinking')).toEqual(['A long answer.']);

    await ask('go on', 'del_2', 5_000);
    target.reply('More.', { id: 'part-2' });
    expect(media.live.contents('commentary')).toEqual(['More.']);
  });

  it('cancels the turn only on an explicit stop', async () => {
    const { target, engine } = await startLive();
    await engine.stopWork();
    expect(target.stops).toBe(1);
  });
});

describe('approvals', () => {
  it('turns the microphone off, says so, and keeps the last words as one draft', async () => {
    const { target, media, engine, drafts, clock } = await startLive();
    media.live.hear('yes do', 1_000);
    media.live.delegate('del_1', 1_200);
    target.waiting(true);
    expect(engine.getSnapshot()).toMatchObject({ phase: 'needs-you', microphoneOn: false });
    expect(media.live.microphone).toBe(false);
    expect(media.live.sent.map(({ type }) => type)).toContain('session.input_audio.mute');
    expect(media.live.contents('commentary')).toEqual([NEEDS_YOU]);

    // Said before the microphone went off, but transcribed and delegated after it.
    media.live.hear(' it', 1_300);
    await clock.advance(300);
    media.live.hear(' now', 1_400);
    media.live.delegate('del_2', 1_500);
    await clock.advance(10_000);
    target.waiting(false);
    await clock.advance(10_000);
    expect(drafts.map(({ text }) => text)).toEqual(['yes do it now']);
    expect(target.sent).toEqual([]);
    expect(engine.getSnapshot()).toMatchObject({ phase: 'listening', microphoneOn: true });
  });

  it.each<[string, (live: Awaited<ReturnType<typeof startLive>>) => unknown]>([
    ['the approval is given', ({ target }) => target.waiting(false)],
    ['voice ends', ({ engine }) => engine.end()],
  ])('drafts the held words at once when %s', async (_, act) => {
    const live = await startLive();
    live.media.live.hear('yes do it', 1_000);
    live.target.waiting(true);
    await act(live);
    expect(live.drafts.map(({ text }) => text)).toEqual(['yes do it']);
  });

  it('leaves the microphone off afterwards when the person had muted it', async () => {
    const { target, media, engine } = await startLive();
    engine.setMuted(true);
    expect(engine.getSnapshot().phase).toBe('muted');
    target.waiting(true);
    target.waiting(false);
    expect(media.live.microphone).toBe(false);
  });
});

describe('a lost connection', () => {
  it('drafts unsent words and repeats nothing after a reconnect', async () => {
    const { target, media, engine, drafts, clock, ask } = await startLive();
    await ask('status', 'del_1', 1_000);
    target.reply('First.\n\nSecond.');
    media.live.hear('one more thing', 5_000);
    media.live.delegate('del_2', 5_100);
    const old = media.live;
    old.events.lost();
    expect(engine.getSnapshot().phase).toBe('lost-connection');
    expect(drafts.map(({ text }) => text)).toEqual(['one more thing']);
    target.reply('Third.', { id: 'part-2', sentKey: target.sent[0]!.key });

    await engine.resume();
    target.reply('First.\n\nSecond.');
    target.reply('Third.', { id: 'part-2', sentKey: target.sent[0]!.key });
    old.delegate('del_3', 9_000);
    await clock.advance(10_000);
    expect(old.closed).toBe(true);
    expect(media.live).not.toBe(old);
    // Only what was never said, and tied to no request of the session that is gone.
    expect(media.live.sent.filter(({ type }) => type === 'session.commentary.append')).toEqual([
      { type: 'session.commentary.append', content: 'Third.', delegation_id: null },
    ]);
    expect(target.sent).toHaveLength(1);
  });

  it('treats a session the provider closed as lost', async () => {
    const { media, engine } = await startLive();
    media.live.events.message({ type: 'session.closed', reason: 'connection_lost' });
    expect(engine.getSnapshot()).toMatchObject({ phase: 'lost-connection', notice: null });
  });

  it('says when a safety filter closed it', async () => {
    const { media, engine } = await startLive();
    media.live.events.message({ type: 'session.closed', reason: 'content' });
    expect(engine.getSnapshot()).toMatchObject({ phase: 'lost-connection', notice: 'content-blocked' });
    await engine.resume();
    expect(engine.getSnapshot()).toMatchObject({ phase: 'listening', notice: null });
  });
});

describe('a provider error', () => {
  it('is named while the session goes on', async () => {
    const { media, engine } = await startLive();
    media.live.fail('unknown_parameter');
    expect(engine.getSnapshot()).toMatchObject({ phase: 'listening', notice: 'voice-error' });
  });

  it('explains a connection that was refused', async () => {
    const { media, engine, target } = createHarness();
    media.connect = async (events) => {
      events.message({ type: 'error', event_id: 'e1', error: { type: 'x', code: 'invalid_model', message: 'raw' } });
      throw new Error('channel closed');
    };
    await engine.start('live', target);
    expect(engine.getSnapshot()).toMatchObject({ phase: 'lost-connection', notice: 'voice-error' });
  });
});

describe('ending', () => {
  it('goes silent at once and closes the connection when the provider confirms', async () => {
    const { media, engine } = await startLive();
    media.live.confirmsClose = false;
    const ending = engine.end();
    expect(media.live).toMatchObject({ microphone: false, playbackStops: 1, closed: false });
    expect(media.live.sent.map(({ type }) => type)).toContain('session.close');
    media.live.events.message({ type: 'session.closed', reason: 'close_requested' });
    await ending;
    expect(media.live.closed).toBe(true);
  });

  it('does not wait long for a provider that stays silent', async () => {
    const { media, engine, clock } = await startLive();
    media.live.confirmsClose = false;
    const ending = engine.end();
    await clock.advance(1_000);
    await ending;
    expect(media.live.closed).toBe(true);
  });

  it('closes the connection even when its channel cannot send any more', async () => {
    const { media, engine, api } = await startLive();
    media.live.send = () => {
      throw new Error('InvalidStateError');
    };
    await engine.end();
    expect(media.live.closed).toBe(true);
    expect(api.ended).toEqual(['live_1']);
  });
});

describe('limits', () => {
  /** Someone talks every minute, so only the session limit can end it. */
  const talk = async ({ media, clock }: Awaited<ReturnType<typeof startLive>>, minutes: number) => {
    for (let minute = 0; minute < minutes; minute++) {
      media.live.events.message({ type: 'session.output_transcript.delta' });
      await clock.advance(MINUTE);
    }
  };

  it('pauses after 30 minutes and continues in a new session', async () => {
    const live = await startLive();
    await talk(live, 29);
    expect(live.engine.getSnapshot().phase).toBe('listening');
    live.media.live.events.message({ type: 'session.output_transcript.delta' });
    await live.clock.advance(MINUTE);
    expect(live.engine.getSnapshot().phase).toBe('paused');
    expect(live.media.live.closed).toBe(true);
    expect(live.media.live.sent.map(({ type }) => type)).toContain('session.close');
    expect(live.api.ended).toEqual(['live_1']);

    await live.engine.resume();
    expect(live.engine.getSnapshot().phase).toBe('listening');
    await live.clock.advance(MINUTE);
    const { elapsedMs, estimatedCostUsd } = live.engine.usage();
    expect(elapsedMs).toBe(31 * MINUTE);
    expect(estimatedCostUsd).toBeCloseTo(31 * 0.05);
  });

  it('ends after 2 quiet minutes when idle', async () => {
    const { engine, clock } = await startLive();
    await clock.advance(2 * MINUTE - 1);
    expect(engine.getSnapshot().phase).toBe('listening');
    await clock.advance(1);
    expect(engine.getSnapshot()).toMatchObject({ phase: 'off', ended: 'quiet' });
  });

  it('ends after 10 quiet minutes while the agent works, however many steps it takes', async () => {
    const { engine, clock, target } = await startLive();
    for (let step = 0; step < 9; step++) {
      target.activity(true, step);
      await clock.advance(MINUTE);
    }
    expect(engine.getSnapshot().phase).toBe('working');
    await clock.advance(MINUTE);
    expect(engine.getSnapshot().ended).toBe('quiet');
    expect(target.stops).toBe(0);
  });

  it('counts at least 15 seconds of a short session', async () => {
    const { engine, clock } = await startLive();
    await clock.advance(1_000);
    await engine.end();
    expect(engine.usage()).toEqual({ elapsedMs: 1_000, estimatedCostUsd: 0.0125 });
  });
});

describe('starting', () => {
  it('names a missing key and a refused microphone', async () => {
    const keyless = createHarness();
    keyless.api.hasKey = false;
    await keyless.engine.start('live', keyless.target);
    expect(keyless.engine.getSnapshot().phase).toBe('no-key');
    expect(keyless.media.connections).toEqual([]);

    const denied = createHarness();
    denied.media.connectError = new MicrophoneDenied();
    await denied.engine.start('live', denied.target);
    expect(denied.engine.getSnapshot().phase).toBe('no-permission');
    denied.media.connectError = null;
    await denied.engine.resume();
    expect(denied.engine.getSnapshot().phase).toBe('listening');
  });

  it('reports a daemon failure by its code', async () => {
    const { api, engine, target } = createHarness();
    api.startError = new ApiRequestError('no', [], 502, 'voice_rate_limited');
    await engine.start('live', target);
    expect(engine.getSnapshot()).toMatchObject({ phase: 'lost-connection', notice: 'voice_rate_limited' });
  });

  it('aborts a connection still being made and never speaks through it', async () => {
    const { media, engine, target, api } = createHarness();
    const connect = media.connect;
    let release = () => {};
    let aborted = false;
    media.connect = async (events) => {
      events.signal.addEventListener('abort', () => (aborted = true));
      const connection = await connect(events);
      await new Promise<void>((resolve) => (release = resolve));
      return connection;
    };
    const starting = engine.start('live', target);
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(engine.getSnapshot().phase).toBe('connecting');
    await engine.end();
    expect(aborted).toBe(true);
    release();
    await starting;
    expect(media.live.closed).toBe(true);
    expect(api.ended).toEqual(['live_1']);
    expect(engine.getSnapshot().phase).toBe('off');
  });

  /** Holds the daemon's answer back until `answer`, while `connect` rejects as `reject` says. */
  async function startSlowly(reject: (signal: AbortSignal, fail: (error: Error) => void) => void) {
    const harness = createHarness();
    const { api, media, engine, target } = harness;
    const startUpstream = api.startLive;
    let answer = () => {};
    api.startLive = async () => {
      await new Promise<void>((resolve) => (answer = resolve));
      return startUpstream();
    };
    media.connect = (events) =>
      new Promise((_, fail) => {
        events.exchange('v=0 offer').catch(() => {});
        reject(events.signal, fail);
      });
    const starting = engine.start('live', target);
    await settle();
    return { ...harness, starting, answer: () => answer() };
  }

  it('ends a paid session that only starts after the person gave up', async () => {
    const { api, engine, starting, answer } = await startSlowly((signal, fail) =>
      signal.addEventListener('abort', () => fail(new Error('aborted'))),
    );
    await engine.end();
    await starting;
    answer();
    await settle();
    expect(api.started).toBe(1);
    expect(api.ended).toEqual(['live_1']);
  });

  it('ends a paid session that only starts after the connection failed', async () => {
    const { api, engine, starting, answer } = await startSlowly((_, fail) => fail(new Error('no route')));
    await starting;
    answer();
    await settle();
    expect(api.ended).toEqual(['live_1']);
    expect(engine.getSnapshot()).toMatchObject({ phase: 'lost-connection', notice: 'unreachable' });
  });
});

describe('a refused request', () => {
  it('is said to be unsent, tied to its request', async () => {
    const { target, media, drafts, ask } = await startLive();
    target.results.push({ kind: 'returned' });
    await ask('deploy it', 'del_1', 1_000);
    expect(drafts.map(({ text }) => text)).toEqual(['deploy it']);
    expect(media.live.sent).toContainEqual({
      type: 'session.commentary.append',
      content: NOT_SENT,
      delegation_id: 'del_1',
    });
  });
});
