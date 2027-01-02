import { CloudError } from '../api/cloud';
import type { BotLink } from '../api/shared-bot-link';
import type { SessionState } from '../api/shared-bot-poller';
import type { BotRow, BotSession } from '../api/shared-bot-types';
import {
  VoiceNotAllowed,
  type SendResult,
  type TargetEvent,
  type VoiceAudience,
  type VoiceReply,
  type VoiceTarget,
} from './ports';

/** A client's own access to its conversation with one shared bot. */
export interface VoiceSharedBotSource {
  readonly botId: string;
  readonly link: Pick<BotLink, 'send' | 'stop'>;
  /** The latest poll. */
  getState(): SessionState;
  /** Keeps polling until unsubscribed. */
  subscribe(listener: () => void): () => void;
  /** Asks for the state now. */
  refresh(): void;
  /** The bot's audience as Cloud has it now, not as last shown. */
  audience(): Promise<VoiceAudience>;
  /** Whether the project allows voice with its shared bots, as Cloud has it now. */
  allowed(): Promise<boolean>;
}

interface Asked {
  readonly key: string;
  readonly text: string;
  /** How many rows there were before it: an earlier, identical question is not this one. */
  readonly from: number;
}

const isQuestion = (row: BotRow, asked: Asked, index: number) => index >= asked.from && row.text.trim() === asked.text;

function repliesAfter({ rows, running }: BotSession, questions: readonly Asked[]) {
  const replies: VoiceReply[] = [];
  const open = [...questions];
  let sentKey: string | undefined;
  let steps = 0;
  rows.forEach((row, index) => {
    if (row.role === 'user') {
      // A message typed in between is not voice's, and neither is its answer.
      const found = open.findIndex((asked) => isQuestion(row, asked, index));
      sentKey = found < 0 ? undefined : open.splice(found, 1)[0]!.key;
      steps = 0;
    }
    if (sentKey === undefined) return;
    if (row.role === 'tool') steps++;
    if (row.role === 'assistant') replies.push({ id: row.id, sentKey, text: row.text, done: row.complete || !running });
  });
  return { replies, steps };
}

function failure(error: unknown): SendResult {
  if (!(error instanceof CloudError)) return { kind: 'uncertain' };
  return { kind: error.status >= 400 && error.status < 500 ? 'returned' : 'uncertain' };
}

export class SharedBotVoiceTarget implements VoiceTarget {
  readonly id: string;
  private reported: VoiceAudience | null = null;
  private session: BotSession | undefined;
  /** Until the first poll answers, an old question could pass for a new one. */
  private known = false;
  private readonly asked: Asked[] = [];
  /** Keys of messages that may have arrived. */
  private readonly unsure = new Set<string>();

  constructor(private readonly source: VoiceSharedBotSource) {
    this.id = source.botId;
  }

  async audience(): Promise<VoiceAudience> {
    if (!(await this.source.allowed())) throw new VoiceNotAllowed();
    this.reported = await this.source.audience();
    return this.reported;
  }

  async send(text: string, key: string): Promise<SendResult> {
    const result = await this.attempt(text, key);
    // A refusal is about this attempt, and the one before may have arrived.
    if (result.kind !== 'sent' && this.unsure.has(key)) return { kind: 'uncertain' };
    if (result.kind === 'uncertain') this.unsure.add(key);
    return result;
  }

  private async attempt(text: string, key: string): Promise<SendResult> {
    const offline = this.read() === 'offline';
    const { reported, source } = this;
    if (!this.known || !reported) return { kind: 'returned' };
    if (offline && !this.unsure.has(key)) return { kind: 'returned' };
    const refusal = await this.refusal(reported);
    if (refusal) return refusal;
    this.expect(text, key);
    try {
      await source.link.send({ kind: 'direct', audienceRevision: reported.revision, requestId: key, question: text });
      source.refresh();
      return { kind: 'sent' };
    } catch (error) {
      // The worker also answers 409 while the bot is busy, and then the audience is still the same.
      const conflict = error instanceof CloudError && error.status === 409;
      return (conflict && (await this.refusal(reported))) || failure(error);
    }
  }

  follow(listener: (event: TargetEvent) => void): () => void {
    this.report(listener);
    return this.source.subscribe(() => this.report(listener));
  }

  async stop(): Promise<void> {
    if (this.session) await this.source.link.stop(this.session.id);
    this.source.refresh();
  }

  /** Why nothing may be sent under the audience the person was told of. */
  private async refusal(reported: VoiceAudience): Promise<SendResult | null> {
    try {
      const [allowed, audience] = await Promise.all([this.source.allowed(), this.source.audience()]);
      if (!allowed) return { kind: 'not-allowed' };
      return audience.revision === reported.revision ? null : { kind: 'audience-changed' };
    } catch {
      return { kind: 'returned' };
    }
  }

  private expect(text: string, key: string): void {
    if (this.asked.some((question) => question.key === key)) return;
    this.asked.push({ key, text: text.trim(), from: this.session?.rows.length ?? 0 });
  }

  private read(): SessionState['status'] {
    const state = this.source.getState();
    if (state.status === 'ready') {
      this.known = true;
      this.session = state.session;
    }
    return state.status;
  }

  private report(listener: (event: TargetEvent) => void): void {
    if (this.read() === 'lost') return listener({ type: 'access-lost' });
    if (!this.session) return;
    const { running, waiting, permission } = this.session;
    const { replies, steps } = repliesAfter(this.session, this.asked);
    for (const reply of replies) listener({ type: 'reply', reply });
    listener({ type: 'activity', running, steps });
    listener({ type: 'attention', waiting: waiting || permission !== undefined });
  }
}
