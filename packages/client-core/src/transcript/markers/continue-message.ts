/**
 * The message that sends a chat on after a usage limit, a restart, a refused login or a refused key cut it off (`StoppedBy::continuation` in the
 * daemon): `<mainframe-continue after="…" at="<epoch ms>" by="itself|person">what the agent was told</…>`.
 */
import type { TranscriptMessage } from '../view-model/transcript-message';

export interface ContinueMessage {
  /** `switch` hands the chat to another provider, whose own divider says so. */
  readonly after: 'limit' | 'restart' | 'sign-in' | 'switch' | 'key' | 'env' | 'env-skipped';
  readonly at: number;
  readonly byItself: boolean;
  readonly told: string;
  /** The credential whose value was replaced after `key`, the variable's name after `env` and `env-skipped`. */
  readonly key?: string;
}

const CONTINUE_RE =
  /^<mainframe-continue after="(limit|restart|sign-in|switch|key|env|env-skipped)" at="(\d+)" by="(itself|person)"(?: key="([^"]*)")?>\n([\s\S]*)\n<\/mainframe-continue>$/;

export function parseContinue(text: string): ContinueMessage | null {
  const match = CONTINUE_RE.exec(text.trim());
  if (!match) return null;
  const [, after, at, by, key, told] = match;
  return {
    after: after as ContinueMessage['after'],
    at: Number(at),
    byItself: by === 'itself',
    told: told!,
    key: key?.replace(/&quot;/g, '"'),
  };
}

const parsed = new WeakMap<TranscriptMessage, ContinueMessage | null>();

export function continueOf(message: TranscriptMessage): ContinueMessage | null {
  if (message.role !== 'user') return null;
  const known = parsed.get(message);
  if (known !== undefined) return known;
  const text = message.content.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('');
  const found = parseContinue(text);
  parsed.set(message, found);
  return found;
}
