// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startRecording } from '../recorder';
import { SpeechGate } from '@qlan-ro/mainframe-client-core/voice/speech-gate';
import { SystemSpeech } from '../system-speech';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('startRecording', () => {
  const released = vi.fn();

  class FakeRecorder extends EventTarget {
    static supported = ['audio/mp4'];
    static isTypeSupported = (type: string) => FakeRecorder.supported.includes(type);
    state = 'inactive';
    readonly mimeType: string;
    constructor(_stream: MediaStream, options: { mimeType?: string; audioBitsPerSecond: number }) {
      super();
      this.mimeType = options.mimeType ?? '';
      expect((options.audioBitsPerSecond / 8) * 600).toBeLessThan(11 * 1024 * 1024);
    }
    start() {
      this.state = 'recording';
    }
    stop() {
      this.state = 'inactive';
      queueMicrotask(() => {
        this.dispatchEvent(Object.assign(new Event('dataavailable'), { data: new Blob(['hello']) }));
        this.dispatchEvent(new Event('stop'));
      });
    }
  }

  beforeEach(() => {
    released.mockClear();
    vi.stubGlobal('MediaRecorder', FakeRecorder);
    const stream = { getTracks: () => [{ stop: released }] };
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: async () => stream } });
  });

  it('gives a compressed recording and has freed the microphone by then', async () => {
    const recording = await startRecording();
    const result = await recording.stop();
    expect(result).toMatchObject({ audio: btoa('hello'), mediaType: 'audio/mp4' });
    expect(released).toHaveBeenCalled();
  });

  it('never claims more than the ten minutes the daemon accepts', async () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(0);
    const recording = await startRecording();
    now.mockReturnValue(600_250);
    expect((await recording.stop()).durationMs).toBe(600_000);
  });

  it('frees the microphone when the recording is thrown away', async () => {
    await (await startRecording()).cancel();
    expect(released).toHaveBeenCalled();
  });
});

describe('SpeechGate', () => {
  it('bridges pauses between words and holds an interruption until the utterance ends', () => {
    const gate = new SpeechGate();
    expect(gate.next(0.1, 0).speaking).toBe(true);
    expect(gate.next(0, 300).speaking).toBe(true);
    gate.skip(300);
    expect(gate.next(0.1, 400)).toEqual({ speaking: false, silenced: true });
    expect(gate.next(0, 1_100)).toEqual({ speaking: false, silenced: false });
    expect(gate.next(0.1, 1_200)).toEqual({ speaking: true, silenced: false });
  });
});

describe('SystemSpeech', () => {
  class FakeUtterance {
    onstart = () => {};
    onend = () => {};
    onerror = (_event: { error: string }) => {};
    constructor(readonly text: string) {}
  }
  const spoken: FakeUtterance[] = [];
  const cancel = vi.fn();

  beforeEach(() => {
    spoken.length = 0;
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
    vi.stubGlobal('speechSynthesis', { speak: (one: FakeUtterance) => spoken.push(one), cancel });
  });

  it('is done at the end of the text, or as soon as it is stopped', async () => {
    const speech = new SystemSpeech();
    const first = speech.read('One.');
    spoken[0]!.onend();
    await first;
    const second = speech.read('Two.');
    speech.stop();
    await second;
    expect(cancel).toHaveBeenCalled();
    expect(spoken.map(({ text }) => text)).toEqual(['One.', 'Two.']);
  });

  it.each([
    ['fails', () => spoken[0]!.onerror({ error: 'synthesis-failed' })],
    ['never starts', () => vi.advanceTimersByTime(5_000)],
  ])('rejects when the voice %s', async (_name, happen) => {
    vi.useFakeTimers();
    const reading = new SystemSpeech().read('One.');
    const refused = expect(reading).rejects.toThrow();
    happen();
    await refused;
  });
});
