import type { VoiceRecording } from '@qlan-ro/mainframe-types';
import type {
  ActiveRecording,
  LiveConnectionEvents,
  SendResult,
  TargetEvent,
  VoiceAudience,
  VoiceClock,
  VoiceTarget,
} from '../../src/voice/ports';
import { VoiceEngine } from '../../src/voice/voice-engine';

/** Lets every promise already settled run its reactions. */
export const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

export class FakeClock implements VoiceClock {
  private time = 0;
  private timers: { at: number; run: () => void }[] = [];

  now = () => this.time;

  schedule = (run: () => void, delayMs: number) => {
    const timer = { at: this.time + delayMs, run };
    this.timers.push(timer);
    return () => void (this.timers = this.timers.filter((other) => other !== timer));
  };

  async advance(ms: number): Promise<void> {
    const end = this.time + ms;
    for (;;) {
      const next = this.timers.filter(({ at }) => at <= end).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      this.timers = this.timers.filter((timer) => timer !== next);
      this.time = Math.max(this.time, next.at);
      next.run();
      await settle();
    }
    this.time = end;
  }
}

export interface WireMessage {
  type: string;
  content?: string;
  delegation_id?: string | null;
}

/** One fake Live session: what the device sent, and the switches of its far end. */
export class FakeConnection {
  sent: WireMessage[] = [];
  microphone = true;
  playbackStops = 0;
  closed = false;
  /** Whether the far end answers `session.close`. */
  confirmsClose = true;

  constructor(
    readonly events: LiveConnectionEvents,
    private readonly log: string[],
  ) {}

  send = (message: object) => {
    this.sent.push(message as WireMessage);
    if ((message as WireMessage).type !== 'session.close' || !this.confirmsClose) return;
    queueMicrotask(() => this.events.message({ type: 'session.closed', event_id: 'end', reason: 'close_requested' }));
  };
  setMicrophone = (on: boolean) => void (this.microphone = on);
  stopPlayback = () => void this.playbackStops++;
  close = () => {
    this.closed = true;
    this.log.push('live closed');
  };

  hear(text: string, startMs: number, eventId = `heard-${startMs}-${text}`) {
    this.events.message({
      type: 'session.input_transcript.delta',
      event_id: eventId,
      delta: text,
      start_ms: startMs,
      end_ms: startMs + 100,
    });
  }

  fail(code: string) {
    this.events.message({
      type: 'error',
      event_id: `error-${code}`,
      error: { type: 'server_error', code, message: 'raw' },
    });
  }

  delegate(id: string, offsetMs: number) {
    this.events.message({
      type: 'session.delegation.created',
      event_id: `evt-${id}`,
      offset_ms: offsetMs,
      delegation: { id, target: 'client' },
    });
  }

  contents(type: 'commentary' | 'thinking'): string[] {
    return this.sent.filter((message) => message.type === `session.${type}.append`).map(({ content }) => content!);
  }
}

export class FakeMedia {
  connections: FakeConnection[] = [];
  connectError: unknown = null;
  recordError: unknown = null;
  recording: VoiceRecording = { audio: 'QQ==', mediaType: 'audio/webm', durationMs: 60_000 };
  recordings: { cancelled: boolean }[] = [];
  /** The microphone of the latest recording goes away. */
  unplug = () => {};

  constructor(readonly log: string[]) {}

  get live(): FakeConnection {
    return this.connections[this.connections.length - 1]!;
  }

  connect = async (events: LiveConnectionEvents) => {
    if (this.connectError) throw this.connectError;
    await events.exchange('v=0 offer');
    const connection = new FakeConnection(events, this.log);
    this.connections.push(connection);
    this.log.push('live opened');
    return connection;
  };

  record = async (lost = () => {}): Promise<ActiveRecording> => {
    if (this.recordError) throw this.recordError;
    this.unplug = lost;
    const state = { cancelled: false };
    this.recordings.push(state);
    this.log.push('microphone on');
    const release = async () => {
      await settle();
      this.log.push('microphone released');
    };
    return {
      stop: () => release().then(() => this.recording),
      cancel: () => release().then(() => void (state.cancelled = true)),
    };
  };
}

export class FakeSpeech {
  private finish: (() => void) | null = null;
  /** Holds each reading open until `done` or `stop`. */
  hold = false;

  constructor(readonly log: string[]) {}

  read = (text: string) => {
    this.log.push(`read: ${text}`);
    if (!this.hold) return Promise.resolve();
    return new Promise<void>((resolve) => (this.finish = resolve));
  };

  done() {
    this.finish?.();
    this.finish = null;
  }

  stop = () => {
    this.log.push('speech stopped');
    this.done();
  };
}

export class FakeTarget implements VoiceTarget {
  sent: { text: string; key: string }[] = [];
  results: (SendResult | Error)[] = [];
  expected: { text: string; key: string }[] = [];
  stops = 0;
  audience?: () => Promise<VoiceAudience>;
  private readonly listeners = new Set<(event: TargetEvent) => void>();

  constructor(readonly id = 'chat-1') {}

  send = async (text: string, key: string): Promise<SendResult> => {
    this.sent.push({ text, key });
    const result = this.results.shift() ?? { kind: 'sent' };
    if (result instanceof Error) throw result;
    return result;
  };

  expectReply = (text: string, key: string) => void this.expected.push({ text, key });

  follow = (listener: (event: TargetEvent) => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  stop = async () => void this.stops++;

  get followers() {
    return this.listeners.size;
  }

  emit(event: TargetEvent) {
    this.listeners.forEach((listener) => listener(event));
  }

  reply(text: string, { id = 'part-1', done = true, sentKey = this.sent[this.sent.length - 1]?.key ?? '' } = {}) {
    this.emit({ type: 'reply', reply: { id, sentKey, text, done } });
  }

  activity(running: boolean, steps = 0) {
    this.emit({ type: 'activity', running, steps });
  }

  waiting(waiting: boolean) {
    this.emit({ type: 'attention', waiting });
  }
}

export class FakeApi {
  hasKey = true;
  started = 0;
  ended: string[] = [];
  transcripts: (string | Error)[] = [];
  startError: unknown = null;

  status = async () => ({
    hasKey: this.hasKey,
    activeSessionId: null,
    liveLimitMs: 1,
    maxRecordingBytes: 1,
    maxRecordingMs: 1,
  });
  startLive = async () => {
    if (this.startError) throw this.startError;
    return { sessionId: `live_${++this.started}`, sdp: 'v=0 answer', model: 'gpt-live-1.2' };
  };
  endLive = async (sessionId: string) => void this.ended.push(sessionId);
  transcribe = async () => {
    const text = this.transcripts.shift() ?? 'hello agent';
    if (text instanceof Error) throw text;
    return { text };
  };
}

export function createHarness() {
  const log: string[] = [];
  const drafts: { targetId: string; text: string }[] = [];
  const clock = new FakeClock();
  const media = new FakeMedia(log);
  const speech = new FakeSpeech(log);
  const api = new FakeApi();
  let ids = 0;
  const engine = new VoiceEngine({
    api,
    media,
    speech,
    clock,
    createId: () => `id-${++ids}`,
    keepDraft: (targetId, text) => void drafts.push({ targetId, text }),
  });
  return { log, drafts, clock, media, speech, api, engine, target: new FakeTarget() };
}

export async function startLive() {
  const harness = createHarness();
  await harness.engine.start('live', harness.target);
  /** Says `text` and has the voice model hand it over. */
  const ask = async (text: string, id: string, atMs: number) => {
    harness.media.live.hear(text, atMs);
    harness.media.live.delegate(id, atMs + 100);
    await harness.clock.advance(1_000);
  };
  return { ...harness, ask };
}

export async function startExact() {
  const harness = createHarness();
  await harness.engine.start('exact', harness.target);
  const say = async (text: string) => {
    harness.api.transcripts.push(text);
    await harness.engine.record();
    await harness.engine.finishRecording();
    await settle();
  };
  return { ...harness, say };
}
