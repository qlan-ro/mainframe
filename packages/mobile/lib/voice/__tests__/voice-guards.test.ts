import { createHarness, settle, startLive } from '@qlan-ro/mainframe-client-core/test/voice-fakes';
import type { VoiceMode } from '@qlan-ro/mainframe-types';
import { expect, it } from 'vitest';
import { BACKGROUND_LIMIT_MS, guardVoice, type VoiceHold } from '../voice-guards';

type Harness = Pick<ReturnType<typeof createHarness>, 'engine' | 'clock'>;

function phone({ engine, clock }: Harness) {
  const held: VoiceHold[] = [];
  const said: string[] = [];
  const signal = <T>() => {
    const listeners = new Set<(value: T) => void>();
    return {
      emit: (value: T) => listeners.forEach((listener) => listener(value)),
      on: (listener: (value: T) => void) => {
        listeners.add(listener);
        return () => void listeners.delete(listener);
      },
      count: () => listeners.size,
    };
  };
  const [interruption, route, away] = [signal<boolean>(), signal<boolean>(), signal<boolean>()];
  const stop = guardVoice(engine, {
    signals: {
      onInterruption: interruption.on,
      onRoute: route.on,
      onAway: away.on,
      holdBackground: () => said.push('hold'),
      releaseBackground: () => said.push('release'),
    },
    clock,
    held: (reason) => held.push(reason),
    leftBehind: () => said.push('left behind'),
  });
  return { interruption, route, away, held, said, stop };
}

it('keeps the microphone off after a call until the person unmutes', async () => {
  const live = await startLive();
  const { interruption, held } = phone(live);
  live.target.activity(true);

  interruption.emit(true);
  interruption.emit(false);

  expect(live.media.live.microphone).toBe(false);
  expect(live.media.live.playbackStops).toBe(1);
  expect(live.engine.getSnapshot()).toMatchObject({ microphoneOn: false, agentRunning: true });
  expect(held).toEqual(['call']);
  expect(live.target.stops).toBe(0);

  live.engine.setMuted(false);
  expect(live.media.live.microphone).toBe(true);
});

it('mutes when a headset is lost, but not when one is connected', async () => {
  const live = await startLive();
  const { route, held } = phone(live);

  route.emit(false);
  expect(live.media.live.microphone).toBe(true);

  route.emit(true);
  expect(live.media.live.microphone).toBe(false);
  expect(held).toEqual(['headset']);
});

type Phone = ReturnType<typeof phone>;
const interruptions: [string, (on: Phone) => void][] = [
  ['a call comes in', ({ interruption }) => interruption.emit(true)],
  ['the headset is lost', ({ route }) => route.emit(true)],
  ['the person leaves the app', ({ away }) => away.emit(true)],
  ['a call takes the person out of the app', ({ interruption, away }) => (interruption.emit(true), away.emit(true))],
];

it.each(interruptions)('keeps a recording as a draft when %s, and sends nothing', async (_, interrupt) => {
  const exact = createHarness();
  await exact.engine.start('exact', exact.target);
  const on = phone(exact);
  await exact.engine.record();
  const written = Promise.withResolvers<{ text: string }>();
  exact.api.transcribe = () => written.promise;

  interrupt(on);
  await settle();
  await settle();
  expect(exact.log).toContain('microphone released');
  expect(on.said).not.toContain('release');

  written.resolve({ text: 'run the tests' });
  await settle();
  expect(exact.drafts.map(({ text }) => text)).toEqual(['run the tests']);
  expect(exact.target.sent).toEqual([]);
  expect(exact.engine.getSnapshot().phase).toBe('ready');
  expect(on.said.at(-1)).toBe('release');
});

it('keeps asking for time in the background until the words are written down, also after a short return', async () => {
  const exact = createHarness();
  await exact.engine.start('exact', exact.target);
  const { away, said } = phone(exact);
  await exact.engine.record();
  const written = Promise.withResolvers<{ text: string }>();
  exact.api.transcribe = () => written.promise;
  away.emit(true);
  await settle();
  away.emit(false);
  away.emit(true);
  await settle();
  expect(said).toEqual(['hold']);
  written.resolve({ text: 'run the tests' });
  await settle();
  expect(said).toEqual(['hold', 'release']);
});

it.each(interruptions.slice(0, 2))('records nothing when %s while the microphone opens', async (_, interrupt) => {
  const exact = createHarness();
  await exact.engine.start('exact', exact.target);
  const on = phone(exact);
  const opened = Promise.withResolvers<void>();
  const { record } = exact.media;
  exact.media.record = async (lost) => {
    await opened.promise;
    return record(lost);
  };
  const recording = exact.engine.record();
  interrupt(on);
  opened.resolve();
  await recording;
  expect(exact.media.recordings).toEqual([{ cancelled: true }]);
  expect(exact.engine.getSnapshot()).toMatchObject({ phase: 'ready', microphoneOn: false });

  await exact.engine.record();
  expect(exact.engine.getSnapshot().phase).toBe('listening');
});

it('keeps a recording that could not be written down in time, and still only drafts it on the next try', async () => {
  const exact = createHarness();
  await exact.engine.start('exact', exact.target);
  const { away } = phone(exact);
  await exact.engine.record();
  exact.api.transcripts.push(new Error('suspended'), 'run the tests');
  away.emit(true);
  await settle();
  await settle();
  away.emit(false);
  expect(exact.engine.getSnapshot().canRetryRecording).toBe(true);
  await exact.engine.retryRecording();
  expect(exact.drafts.map(({ text }) => text)).toEqual(['run the tests']);
  expect(exact.target.sent).toEqual([]);
});

it('mutes at once in the background and ends the paid session if the person stays away', async () => {
  const live = await startLive();
  const { away, said } = phone(live);

  away.emit(true);
  expect(live.media.live.microphone).toBe(false);
  await live.clock.advance(BACKGROUND_LIMIT_MS - 1);
  expect(live.engine.getSnapshot().phase).toBe('muted');

  await live.clock.advance(6_000);
  expect(live.engine.getSnapshot().phase).toBe('off');
  expect(live.media.live.closed).toBe(true);
  expect(live.api.ended).toEqual(['live_1']);
  expect(said).toEqual(['hold', 'left behind', 'release']);
});

it('stays muted, but on, when the person comes back in time', async () => {
  const live = await startLive();
  const { away, said } = phone(live);
  away.emit(true);
  await live.clock.advance(5_000);
  away.emit(false);
  await live.clock.advance(BACKGROUND_LIMIT_MS);
  expect(live.engine.getSnapshot().phase).toBe('muted');
  expect(said).not.toContain('left behind');
});

it('ends a session whose timers stood still while the app was suspended', async () => {
  const live = await startLive();
  let now = 0;
  const { away } = phone({ engine: live.engine, clock: { now: () => now, schedule: () => () => {} } as never });
  away.emit(true);
  now = BACKGROUND_LIMIT_MS * 10;
  away.emit(false);
  await live.clock.advance(1_500);
  expect(live.engine.getSnapshot().phase).toBe('off');
});

it('does not open the microphone when the session connects after the person left', async () => {
  const harness = createHarness();
  let answer = () => {};
  const { connect } = harness.media;
  harness.media.connect = async (events) => {
    await new Promise<void>((resolve) => (answer = resolve));
    return connect(events);
  };
  const { away } = phone(harness);
  const starting = harness.engine.start('live', harness.target);
  await settle();
  away.emit(true);
  answer();
  await starting;
  expect(harness.media.live.microphone).toBe(false);
});

it('keeps an Exact session, which costs nothing while it waits', async () => {
  const exact = createHarness();
  await exact.engine.start('exact', exact.target);
  const { away, said } = phone(exact);
  away.emit(true);
  await exact.clock.advance(BACKGROUND_LIMIT_MS * 2);
  expect(exact.engine.getSnapshot().phase).toBe('ready');
  expect(said).toEqual([]);
});

it('stops listening to the phone once the session is over', async () => {
  const live = await startLive();
  const { interruption, route, away, stop } = phone(live);
  stop();
  expect([interruption, route, away].map(({ count }) => count())).toEqual([0, 0, 0]);
});

const spokenIn = {
  live: ({ media }: ReturnType<typeof createHarness>) => media.live.contents('commentary'),
  exact: ({ log }: ReturnType<typeof createHarness>) =>
    log.filter((line) => line.startsWith('read: ')).map((line) => line.slice(6)),
};

it.each<[string, VoiceMode, (on: ReturnType<typeof phone>, engine: Harness['engine']) => void]>([
  ['a glance at another app', 'exact', ({ away }) => (away.emit(true), away.emit(false))],
  ['a glance at another app', 'live', ({ away }) => (away.emit(true), away.emit(false))],
  ['a call', 'exact', ({ interruption }) => (interruption.emit(true), interruption.emit(false))],
  ['a call and an unmute', 'live', ({ interruption }, engine) => (interruption.emit(true), engine.setMuted(false))],
  [
    'a sound that never gave the phone back',
    'exact',
    ({ interruption, away }) => (interruption.emit(true), away.emit(true), away.emit(false)),
  ],
  ['a lost headset', 'exact', ({ route }) => route.emit(true)],
  ['a lost headset and an unmute', 'live', ({ route }, engine) => (route.emit(true), engine.setMuted(false))],
])('speaks the awaited answer after %s in %s mode', async (_, mode, interrupt) => {
  const harness = createHarness();
  await harness.engine.start(mode, harness.target);
  const signals = phone(harness);
  harness.engine.sendDraft('Run the tests');

  interrupt(signals, harness.engine);
  harness.target.reply('They pass.');
  await settle();

  expect(spokenIn[mode](harness)).toEqual(['They pass.']);
});

it.each<VoiceMode>(['live', 'exact'])(
  'keeps an answer cut off that the person had stopped before leaving in %s mode',
  async (mode) => {
    const harness = createHarness();
    await harness.engine.start(mode, harness.target);
    const { away } = phone(harness);
    harness.engine.sendDraft('Run the tests');
    harness.engine.interrupt();
    away.emit(true);
    away.emit(false);
    harness.target.reply('They pass.');
    await settle();
    expect(spokenIn[mode](harness)).toEqual([]);
  },
);
