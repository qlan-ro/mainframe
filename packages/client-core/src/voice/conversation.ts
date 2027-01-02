import type { SendResult, TargetEvent, VoiceAudience, VoiceTarget } from './ports';
import { ReplyReader } from './speakable';

/** Why a voice session ended without the person asking. */
export type VoiceEnd =
  | 'quiet'
  | 'audience-changed'
  | 'not-allowed'
  | 'access-lost'
  /** The chat was archived or deleted. */
  | 'chat-ended'
  /** The microphone was unplugged during a recording. */
  | 'microphone-lost'
  /** The app ended it for something else, such as another session, and nothing needs saying. */
  | 'replaced';

export type VoiceNotice =
  | 'send-refused'
  | 'nothing-heard'
  | 'microphone-failed'
  | 'speech-failed'
  /** The voice provider reported an error. The session goes on unless the phase says otherwise. */
  | 'voice-error'
  /** The voice provider's safety filter ended the session. */
  | 'content-blocked';

export interface ConversationHost {
  /** New paragraphs of a reply, each given once. */
  paragraphs(texts: readonly string[], sentKey: string): void;
  /** The voice is kept quiet, so paragraphs given now go unheard. */
  quiet(): boolean;
  attention(waiting: boolean): void;
  notSent(sentKey: string): void;
  activity(running: boolean): void;
  /** The chat may no longer be spoken to. */
  cut(reason: VoiceEnd): void;
  notice(notice: VoiceNotice): void;
  changed(): void;
  /** Sent without an answer. It may be in the chat, so only `resend` may send it again. */
  unconfirmed(message: VoiceMessage): void;
  keepDraft(text: string): void;
}

/** The latest answer, kept until the person says something new. */
export interface VoiceAnswer {
  readonly sentKey: string;
  readonly texts: readonly string[];
  /** Some of it came while the voice was kept quiet. */
  readonly unheard: boolean;
}

export interface VoiceMessage {
  readonly text: string;
  readonly key: string;
}

/** One voice session's dealings with its chat: what it sent, and what came back since. */
export class Conversation {
  audience: VoiceAudience | null = null;
  running = false;
  steps = 0;
  waiting = false;
  answer: VoiceAnswer | null = null;
  private readonly used = new Set<string>();
  private readonly reader = new ReplyReader();
  private unfollow: (() => void) | null = null;
  private closed = false;

  constructor(
    readonly target: VoiceTarget,
    private readonly host: ConversationHost,
  ) {}

  async open(): Promise<void> {
    const audience = (await this.target.audience?.()) ?? null;
    if (this.closed) return;
    this.audience = audience;
    this.unfollow = this.target.follow((event) => this.receive(event));
    this.host.changed();
  }

  /** Sends at most one message per key. While the agent waits for the screen, the words stay a draft. */
  async send(text: string, key: string): Promise<void> {
    if (this.used.has(key)) return;
    this.used.add(key);
    this.forgetAnswer();
    if (this.waiting || this.closed) return this.host.keepDraft(text);
    await this.deliver({ text, key });
  }

  /** The same message under its own key, so the chat takes it at most once. */
  resend(message: VoiceMessage): Promise<void> {
    return this.deliver(message);
  }

  /** The person talks again: the last answer is behind them. */
  forgetAnswer(): void {
    if (!this.answer) return;
    this.answer = null;
    this.host.changed();
  }

  /** The paragraphs of a finished answer, to be said again. */
  takeAnswer(): readonly string[] | null {
    if (this.running || !this.answer) return null;
    this.answer = { ...this.answer, unheard: false };
    this.host.changed();
    return this.answer.texts;
  }

  close(): void {
    this.closed = true;
    this.unfollow?.();
    this.unfollow = null;
  }

  private async deliver(message: VoiceMessage): Promise<void> {
    const result = await this.target.send(message.text, message.key).catch((): SendResult => ({ kind: 'uncertain' }));
    if (result.kind === 'uncertain') this.host.unconfirmed(message);
    if (result.kind === 'returned') {
      this.host.keepDraft(result.text ?? message.text);
      this.host.notice('send-refused');
      this.host.notSent(message.key);
    }
    if (result.kind === 'audience-changed' || result.kind === 'not-allowed') {
      this.host.keepDraft(message.text);
      if (!this.closed) this.host.cut(result.kind);
    }
    this.host.changed();
  }

  private keepAnswer(texts: readonly string[], sentKey: string): void {
    const before = this.answer?.sentKey === sentKey ? this.answer : null;
    const unheard = this.host.quiet() || before?.unheard === true;
    this.answer = { sentKey, texts: [...(before?.texts ?? []), ...texts], unheard };
    this.host.changed();
  }

  private receive(event: TargetEvent): void {
    if (this.closed) return;
    if (event.type === 'reply') {
      const texts = this.reader.take(event.reply);
      if (!texts.length) return;
      this.keepAnswer(texts, event.reply.sentKey);
      return this.host.paragraphs(texts, event.reply.sentKey);
    }
    if (event.type === 'access-lost') return this.host.cut('access-lost');
    if (event.type === 'attention') {
      if (event.waiting === this.waiting) return;
      this.waiting = event.waiting;
      this.host.attention(event.waiting);
    } else {
      if (event.running === this.running && event.steps === this.steps) return;
      this.running = event.running;
      this.steps = event.steps;
      this.host.activity(event.running);
    }
    this.host.changed();
  }
}
