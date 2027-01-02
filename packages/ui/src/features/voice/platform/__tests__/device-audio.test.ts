// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startRecording } from '../recorder';
import { VOICE_DEFAULTS, useVoicePrefs } from '../../voice-prefs';
import { SystemSpeech } from '../system-speech';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('startRecording', () => {
  const released = vi.fn();
  let track: EventTarget;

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
    track = Object.assign(new EventTarget(), { stop: released });
    const stream = { getTracks: () => [track] };
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: async () => stream } });
  });

  it('gives a compressed recording and has freed the microphone by then', async () => {
    const recording = await startRecording(() => {});
    const result = await recording.stop();
    expect(result).toMatchObject({ audio: btoa('hello'), mediaType: 'audio/mp4' });
    expect(released).toHaveBeenCalled();
  });

  it('never claims more than the ten minutes the daemon accepts', async () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(0);
    const recording = await startRecording(() => {});
    now.mockReturnValue(600_250);
    expect((await recording.stop()).durationMs).toBe(600_000);
  });

  it('says that the microphone was unplugged and keeps what was recorded until then', async () => {
    const lost = vi.fn();
    const recording = await startRecording(lost);
    expect(lost).not.toHaveBeenCalled();
    track.dispatchEvent(new Event('ended'));
    expect(lost).toHaveBeenCalledOnce();
    expect((await recording.stop()).audio).toBe(btoa('hello'));
  });

  it('frees the microphone when the recording is thrown away', async () => {
    await (await startRecording(() => {})).cancel();
    expect(released).toHaveBeenCalled();
  });
});

describe('SystemSpeech', () => {
  class FakeUtterance {
    onstart = () => {};
    onend = () => {};
    onerror = (_event: { error: string }) => {};
    voice?: { voiceURI: string };
    lang = '';
    rate = 1;
    constructor(readonly text: string) {}
  }
  const spoken: FakeUtterance[] = [];
  const cancel = vi.fn();

  beforeEach(() => {
    spoken.length = 0;
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
    useVoicePrefs.setState(VOICE_DEFAULTS);
    const getVoices = () => [{ voiceURI: 'ioana', lang: 'ro-RO' }];
    vi.stubGlobal('speechSynthesis', { speak: (one: FakeUtterance) => spoken.push(one), cancel, getVoices });
  });

  it('speaks with the chosen voice and speed, and with the system’s voice once the chosen one is gone', () => {
    const speech = new SystemSpeech();
    useVoicePrefs.setState({ voice: 'ioana', rate: 1.5 });
    void speech.read('Unu.');
    expect(spoken[0]).toMatchObject({ voice: { voiceURI: 'ioana' }, lang: 'ro-RO', rate: 1.5 });
    useVoicePrefs.setState({ voice: 'removed' });
    void speech.read('One.');
    expect(spoken[1]!.voice).toBeUndefined();
    expect(spoken[1]!.lang).toBe(navigator.language);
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
