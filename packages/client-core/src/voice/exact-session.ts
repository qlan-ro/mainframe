import type { VoiceRecording } from '@qlan-ro/mainframe-types';
import { NEEDS_YOU, NOT_SENT, type DriverHost, type DriverPhase, type VoiceDriver } from './driver';
import { Hush, type VoicePause } from './hush';
import { RECORDING_LIMIT_MS, RECORDING_MIN_MS } from './limits';
import type { ActiveRecording } from './ports';

/** `draft`: an interruption ended the recording, so it is not sent. `cut-off`: the microphone is gone, and voice ends too. */
type Ending = 'send' | 'draft' | 'cut-off';

/** Exact mode: one recording at a time in, whole paragraphs out in the device's own voice. */
export class ExactSession implements VoiceDriver {
  private recording: ActiveRecording | null = null;
  /** From the tap until the microphone is released: nothing is read meanwhile. */
  private microphoneBusy = false;
  /** The device needed the microphone while it was still opening. */
  private interrupted = false;
  private transcribing = 0;
  private reading = false;
  private queue: string[] = [];
  private closed = false;
  readonly hush = new Hush();
  /** Counts the times the agent began to wait: words recorded before one are never sent after it. */
  private waits = 0;
  private cancelLimit = () => {};
  /** Recorded, but not transcribed: kept so the person need not say it again. */
  private failed: { readonly audio: VoiceRecording; readonly ending: Ending } | null = null;

  constructor(private readonly host: DriverHost) {}

  get phase(): DriverPhase {
    if (this.recording) return 'listening';
    if (this.microphoneBusy || this.transcribing > 0) return 'busy';
    return this.reading ? 'speaking' : 'ready';
  }

  get microphoneOn(): boolean {
    return this.recording !== null;
  }

  get canRetry(): boolean {
    return this.failed !== null;
  }

  async start(): Promise<void> {}

  async record(): Promise<void> {
    if (this.microphoneBusy || this.closed || this.host.conversation.waiting) return;
    this.microphoneBusy = true;
    this.interrupted = false;
    this.unpause();
    this.host.conversation.forgetAnswer();
    this.failed = null;
    // Before the stop, which would otherwise move the reading on to the next paragraph.
    this.queue = [];
    this.host.deps.speech.stop();
    try {
      const recording = await this.host.deps.media.record(() => void this.finish('cut-off'));
      // Closed, interrupted, or the agent began to wait, while the microphone opened.
      if (this.closed || this.interrupted || this.host.conversation.waiting) {
        await recording.cancel();
        this.release();
        return;
      }
      this.recording = recording;
      this.host.usage.recordingStarted(this.host.deps.clock.now());
      this.cancelLimit = this.host.deps.clock.schedule(() => void this.finish(), RECORDING_LIMIT_MS);
      this.host.changed();
    } catch (error) {
      this.release();
      this.host.failed(error);
    }
  }

  /** Stops recording and writes down what was said. */
  async finish(ending: Ending = 'send'): Promise<void> {
    this.interrupted = ending === 'draft';
    const waits = this.waits;
    const audio = await this.takeAudio(ending);
    if (audio) await this.transcribe(audio, waits, ending);
  }

  async cancel(): Promise<void> {
    const recording = this.takeRecording();
    if (!recording) return;
    await recording.cancel().catch(() => {});
    this.release();
  }

  async retry(): Promise<void> {
    const { failed } = this;
    this.failed = null;
    if (failed) await this.transcribe(failed.audio, this.waits, failed.ending);
  }

  paragraphs(texts: readonly string[]): void {
    if (this.closed || this.hush.on) return;
    this.queue.push(...texts);
    void this.readOn();
  }

  repeat(texts: readonly string[]): void {
    this.hush.end();
    this.queue = [...texts];
    void this.readOn();
  }

  attention(waiting: boolean): void {
    if (!waiting) return;
    void this.finish();
    this.waits++;
    this.queue.push(NEEDS_YOU);
    void this.readOn();
  }

  notSent(): void {
    if (this.closed) return;
    this.queue.push(NOT_SENT);
    void this.readOn();
  }

  activity(): void {}

  resumeReading(): void {
    this.hush.end();
  }

  interrupt(): void {
    this.hush.cut();
    this.silence();
  }

  pause(reason: VoicePause): void {
    this.hush.pause(reason);
    this.silence();
  }

  unpause(reason?: VoicePause): void {
    this.hush.unpause(reason);
  }

  async close(keepAll: boolean): Promise<void> {
    this.closed = true;
    this.silence();
    if (!keepAll) return this.cancel();
    void this.retry();
    const { waits } = this;
    const audio = await this.takeAudio();
    // Not awaited: the next session needs only the microphone.
    if (audio) void this.transcribe(audio, waits);
  }

  private silence(): void {
    this.queue = [];
    this.host.deps.speech.stop();
  }

  private takeRecording(): ActiveRecording | null {
    const recording = this.recording;
    if (recording) this.host.usage.recordingEnded(this.host.deps.clock.now());
    this.recording = null;
    this.cancelLimit();
    return recording;
  }

  /** What was recorded, once the microphone is released. Null when there is nothing to write down. */
  private async takeAudio(ending: Ending = 'send'): Promise<VoiceRecording | null> {
    const recording = this.takeRecording();
    if (!recording) return null;
    try {
      const audio = await recording.stop();
      this.release();
      if (audio.durationMs >= RECORDING_MIN_MS) return audio;
      this.host.notice(ending === 'cut-off' ? 'microphone-failed' : 'nothing-heard');
    } catch {
      this.release();
      this.host.notice('microphone-failed');
    }
    return null;
  }

  private release(): void {
    this.microphoneBusy = false;
    void this.readOn();
    this.host.changed();
  }

  private async transcribe(audio: VoiceRecording, waits: number, ending: Ending = 'send'): Promise<void> {
    this.transcribing++;
    this.host.changed();
    try {
      const { text } = await this.host.deps.api.transcribe(audio);
      this.host.usage.transcribed(audio.durationMs);
      await this.deliver(text.trim(), waits, ending);
    } catch (error) {
      if (!this.closed) this.failed = { audio, ending };
      this.host.failed(error);
    } finally {
      this.transcribing--;
      this.host.changed();
    }
  }

  private async deliver(text: string, waits: number, ending: Ending): Promise<void> {
    const { conversation, deps } = this.host;
    if (!text) return this.host.notice('nothing-heard');
    if (ending === 'cut-off') {
      this.host.keepDraft(text);
      return this.host.end('microphone-lost');
    }
    // Others read a shared bot's chat, so its words wait in the composer for the person to send them.
    const held = this.closed || ending === 'draft' || waits !== this.waits;
    if (held || conversation.audience) return this.host.keepDraft(text);
    this.resumeReading();
    // Not awaited: behind a running turn the answer comes only once the message leaves the queue.
    void conversation.send(text, `voice-exact-${deps.createId()}`);
  }

  private async readOn(): Promise<void> {
    if (this.reading) return;
    this.reading = true;
    this.host.changed();
    try {
      while (this.queue.length > 0 && !this.microphoneBusy && !this.closed) {
        await this.host.deps.speech.read(this.queue.shift()!);
      }
    } catch {
      this.queue = [];
      this.host.notice('speech-failed');
    } finally {
      this.reading = false;
      this.host.changed();
    }
  }
}
