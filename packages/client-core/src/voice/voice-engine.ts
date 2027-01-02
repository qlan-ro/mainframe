import type { VoiceMode } from '@qlan-ro/mainframe-types';
import { voiceErrorCode } from '../api/voice';
import { Conversation, type VoiceEnd, type VoiceMessage, type VoiceNotice } from './conversation';
import type { DriverHost } from './driver';
import { ExactSession } from './exact-session';
import type { VoicePause } from './hush';
import { UsageMeter, type VoiceUsage } from './limits';
import { LiveSession } from './live-session';
import { MicrophoneDenied, VoiceNotAllowed, type VoiceEngineDeps, type VoiceTarget } from './ports';
import { OFF, phaseOf, type VoiceSnapshot } from './snapshot';

export type { VoicePhase, VoiceSnapshot } from './snapshot';

type Blocked = 'no-key' | 'no-permission' | null;

interface Run {
  readonly mode: VoiceMode;
  readonly conversation: Conversation;
  readonly driver: LiveSession | ExactSession;
  readonly usage: UsageMeter;
  blocked: Blocked;
  notice: VoiceSnapshot['notice'];
  ready: boolean;
  beginning: boolean;
  /** The daemon or the chat could not be asked before the session began. */
  failed: boolean;
}

/** Runs one voice session at a time, against the chat it was started in. */
export class VoiceEngine {
  private run: Run | null = null;
  private lastUsage: VoiceUsage = { elapsedMs: 0, estimatedCostUsd: 0 };
  private snapshot: VoiceSnapshot = OFF;
  private readonly listeners = new Set<() => void>();
  private closing: Promise<void> = Promise.resolve();
  /** They outlive their session: losing one silently, or sending it twice, would both be wrong. */
  private unconfirmed: readonly { readonly conversation: Conversation; readonly message: VoiceMessage }[] = [];

  constructor(private readonly deps: VoiceEngineDeps) {}

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  /** The same object until something changes. */
  readonly getSnapshot = (): VoiceSnapshot => this.snapshot;

  /** Changes with the clock, so read it on a timer while a session runs. */
  usage(): VoiceUsage {
    return this.run?.usage.read(this.deps.clock.now()) ?? this.lastUsage;
  }

  /** Ends the running session, if any, and starts one with `target`. */
  async start(mode: VoiceMode, target: VoiceTarget): Promise<void> {
    this.finish('replaced');
    const run = this.createRun(mode, target);
    this.run = run;
    this.publish();
    await this.closing;
    await this.begin(run);
  }

  /** Reconnects after a lost connection, or continues after the time limit. */
  async resume(): Promise<void> {
    const run = this.run;
    if (!run) return;
    this.clearTrouble(run);
    await this.begin(run);
  }

  /** Ends voice. The agent keeps working. With a `reason` the person did not ask for it, so unsent words are kept. */
  async end(reason: VoiceEnd | null = null): Promise<void> {
    this.finish(reason);
    await this.closing;
  }

  setMuted(muted: boolean): void {
    if (this.run?.driver instanceof LiveSession) this.run.driver.setMuted(muted);
  }

  /** Stops the sound, not the work. */
  interrupt(): void {
    this.run?.driver.interrupt();
  }

  /** Stops the sound while the device needs it elsewhere. Unmuting, recording or a new request ends it too. */
  pause(reason: VoicePause): void {
    this.run?.driver.pause(reason);
  }

  /** Lifts one pause, or all of them. The person's own `interrupt` stays. */
  unpause(reason?: VoicePause): void {
    this.run?.driver.unpause(reason);
  }

  /** Says the latest answer from its start. The microphone stays as it is. */
  repeatAnswer(): void {
    const texts = this.run?.conversation.takeAnswer();
    if (texts) this.run?.driver.repeat(texts);
  }

  /** Cancels the agent's turn. Nothing said aloud does this. */
  async stopWork(): Promise<void> {
    const run = this.run;
    if (!run) return;
    run.driver.interrupt();
    await run.conversation.target.stop();
  }

  record(): Promise<void> {
    if (this.run?.ready) this.clearTrouble(this.run);
    return this.exact()?.record() ?? Promise.resolve();
  }

  finishRecording(ending: 'send' | 'draft' = 'send'): Promise<void> {
    return this.exact()?.finish(ending) ?? Promise.resolve();
  }

  cancelRecording(): Promise<void> {
    return this.exact()?.cancel() ?? Promise.resolve();
  }

  retryRecording(): Promise<void> {
    if (this.run?.ready) this.clearTrouble(this.run);
    return this.exact()?.retry() ?? Promise.resolve();
  }

  /**
   * Sends composer text through this session, so its reply is read. False when voice cannot take it now: the
   * text is still the caller's to send. Text that was taken and then refused comes back through `keepDraft`.
   */
  sendDraft(text: string): boolean {
    const run = this.run;
    if (!run?.ready || run.conversation.waiting || !text.trim()) return false;
    run.driver.resumeReading();
    void run.conversation.send(text, `voice-draft-${this.deps.createId()}`);
    return true;
  }

  /** The chat is about to send `text` its own way, with photos or as a steer: its reply is read too. Sends nothing. */
  expectReply(text: string): void {
    const run = this.run;
    if (!run?.ready) return;
    run.driver.resumeReading();
    run.conversation.target.expectReply?.(text, `voice-beside-${this.deps.createId()}`);
  }

  async retryUnconfirmed(): Promise<void> {
    const messages = this.unconfirmed;
    this.unconfirmed = [];
    this.republish();
    for (const { conversation, message } of messages) await conversation.resend(message);
  }

  /** The person looked for themselves: nothing is sent again. */
  dismissUnconfirmed(): void {
    this.unconfirmed = [];
    this.republish();
  }

  /** The person is trying again: what stopped them last time may be gone. */
  private clearTrouble(run: Run): void {
    run.blocked = null;
    run.notice = null;
  }

  private exact(): ExactSession | undefined {
    const run = this.run;
    return run?.ready && run.driver instanceof ExactSession ? run.driver : undefined;
  }

  private createRun(mode: VoiceMode, target: VoiceTarget): Run {
    const usage = new UsageMeter();
    const current = () => this.run === run;
    const keepDraft = (text: string) => {
      if (text) this.deps.keepDraft(target.id, text);
    };
    const notice = (value: VoiceNotice) => {
      run.notice = value;
      this.publish();
    };
    const end = (reason: VoiceEnd) => current() && this.finish(reason);
    const changed = () => current() && this.publish();
    const conversation = new Conversation(target, {
      paragraphs: (texts, sentKey) => run.driver.paragraphs(texts, sentKey),
      quiet: () => run.driver.hush.on,
      attention: (waiting) => run.driver.attention(waiting),
      notSent: (sentKey) => run.driver.notSent(sentKey),
      activity: (running) => run.driver.activity(running),
      cut: end,
      notice,
      changed,
      unconfirmed: (message) => {
        this.unconfirmed = [...this.unconfirmed, { conversation, message }];
        this.republish();
      },
      keepDraft,
    });
    const failed = (error: unknown) => this.fail(run, error);
    const host: DriverHost = { deps: this.deps, conversation, usage, keepDraft, notice, failed, changed, end };
    const driver = mode === 'live' ? new LiveSession(host) : new ExactSession(host);
    const run: Run = {
      mode,
      conversation,
      driver,
      usage,
      blocked: null,
      notice: null,
      ready: false,
      beginning: false,
      failed: false,
    };
    return run;
  }

  /** A second tap while the first is still connecting changes nothing. */
  private async begin(run: Run): Promise<void> {
    if (this.run !== run || run.beginning) return;
    run.beginning = true;
    await this.connect(run);
    run.beginning = false;
  }

  private async connect(run: Run): Promise<void> {
    run.failed = false;
    this.publish();
    try {
      if (!run.ready) {
        const { hasKey } = await this.deps.api.status();
        if (this.run !== run) return;
        if (!hasKey) return this.block(run, 'no-key');
        await run.conversation.open();
        if (this.run !== run) return run.conversation.close();
        run.ready = true;
      }
    } catch (error) {
      run.failed = true;
      return this.fail(run, error);
    }
    await run.driver.start();
    this.publish();
  }

  private block(run: Run, blocked: Blocked): void {
    run.blocked = blocked;
    this.publish();
  }

  private fail(run: Run, error: unknown): void {
    if (this.run !== run) return;
    const code = voiceErrorCode(error);
    if (error instanceof VoiceNotAllowed) return this.finish('not-allowed');
    if (error instanceof MicrophoneDenied) return this.block(run, 'no-permission');
    if (code === 'voice_no_key') return this.block(run, 'no-key');
    run.notice = code ?? 'unreachable';
    this.publish();
  }

  private finish(reason: VoiceEnd | null): void {
    const run = this.run;
    if (!run) return;
    this.lastUsage = run.usage.read(this.deps.clock.now());
    this.run = null;
    // Words nobody asked to send are small talk when the person ends voice, and lost work when they did not.
    const closing = run.driver.close(reason !== null);
    run.conversation.close();
    this.closing = Promise.all([this.closing, closing]).then(() => {});
    this.lastUsage = run.usage.read(this.deps.clock.now());
    this.snapshot = { ...OFF, ended: reason, targetId: run.conversation.target.id };
    this.republish();
  }

  private publish(): void {
    const run = this.run;
    if (!run) return;
    const { conversation, driver, blocked, failed, ready, mode } = run;
    const { running, waiting, answer } = conversation;
    this.snapshot = {
      phase: phaseOf({ mode, blocked, failed, ready, driver: driver.phase, running, waiting }),
      mode: run.mode,
      targetId: conversation.target.id,
      microphoneOn: driver.microphoneOn,
      agentRunning: running,
      answer: running || !answer ? null : answer.unheard ? 'unheard' : 'said',
      audience: conversation.audience,
      unconfirmed: [],
      canRetryRecording: driver instanceof ExactSession && driver.canRetry,
      notice: run.notice,
      ended: null,
    };
    this.republish();
  }

  private republish(): void {
    this.snapshot = { ...this.snapshot, unconfirmed: this.unconfirmed.map(({ message }) => message.text) };
    this.listeners.forEach((listener) => listener());
  }
}
