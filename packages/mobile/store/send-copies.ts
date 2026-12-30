import type { EmbedUnsettledSend } from '@qlan-ro/mainframe-client-core/embed/unsettled-send';
import type { SelectedImage } from '../components/chat/Composer';

export type ComposerDraft = { text: string; images: SelectedImage[] };

/** What a draft went out as. Sent again as it was, it is the same message and keeps the key. */
export interface SentAs {
  key: string;
  content: string;
  /** The session a first message was for. */
  chatId?: string;
  attachmentIds?: string[];
  /** The app restarted without its photos: the key only tells whether it arrived, and sends nothing. */
  photosLost?: true;
  /** It went out without an answer, so it may have arrived. */
  unsure?: true;
}

/** A sent message that is not settled: the phone's own copy, kept until the transcript page says it is. */
export interface SendCopy extends EmbedUnsettledSend {
  /** The draft it came from, and goes back to. */
  draftKey: string;
  draft: ComposerDraft;
  /** Its page is gone, and the daemon had it queued: the next page of its chat says what became of it. */
  left?: true;
  /** It goes back once the send that its draft has out is over. */
  returning?: true;
  photosLost?: true;
}

/** A send without an answer yet. The message is safe here, whatever becomes of the composer meanwhile. */
export interface Outgoing {
  /** What the composer held. */
  draft: ComposerDraft;
  /** The text that goes out, with its quote and references. */
  content: string;
  sent?: SentAs;
  /** The composer was changed since. */
  edited?: true;
  photosLost?: true;
}

/** What a composer has to say, once, about a message that came back. */
export interface DraftNotice {
  unconfirmed?: true;
  photosLost?: true;
}

export interface CopyState {
  drafts: Record<string, ComposerDraft>;
  sending: Record<string, Outgoing | undefined>;
  sentAs: Record<string, SentAs>;
  copies: Record<string, SendCopy>;
  notices: Record<string, DraftNotice>;
}

export const EMPTY: ComposerDraft = { text: '', images: [] };
export const isEmpty = ({ text, images }: ComposerDraft) => !text && !images.length;

export const without = <T>(record: Record<string, T>, key: string): Record<string, T> =>
  Object.fromEntries(Object.entries(record).filter(([name]) => name !== key));

export const joinDrafts = (first: ComposerDraft, second: ComposerDraft): ComposerDraft => ({
  text: [first.text, second.text].filter(Boolean).join('\n\n'),
  images: [...first.images, ...second.images],
});

/** What was written and attached since `sent` went out. */
export const since = (draft: ComposerDraft, sent: ComposerDraft): ComposerDraft => ({
  text: draft.text === sent.text ? '' : draft.text,
  images: draft.images.filter((image) => !sent.images.includes(image)),
});

export const withDraft = (drafts: CopyState['drafts'], key: string, draft: ComposerDraft) =>
  isEmpty(draft) ? without(drafts, key) : { ...drafts, [key]: draft };

export const noted = (notices: CopyState['notices'], key: string, notice: DraftNotice) =>
  notice.unconfirmed || notice.photosLost ? { ...notices, [key]: { ...notices[key], ...notice } } : notices;

const byId = (copies: SendCopy[]) => Object.fromEntries(copies.map((copy) => [copy.id, copy]));

/** Puts one copy back in its draft, ahead of what was written since. Joined with anything, it is a new message. */
function giveBackOne(state: CopyState, { draftKey, draft, key, photosLost, ...copy }: SendCopy): CopyState {
  const written = state.drafts[draftKey];
  const unsure = copy.state !== 'refused' && { unsure: true as const };
  const sent: SentAs = { key, content: draft.text, ...(photosLost && { photosLost }), ...unsure };
  const sentAs = { ...state.sentAs, [draftKey]: sent };
  return {
    ...state,
    drafts: withDraft(state.drafts, draftKey, joinDrafts(draft, written ?? EMPTY)),
    sentAs: written || state.sentAs[draftKey] ? without(state.sentAs, draftKey) : sentAs,
    notices: noted(state.notices, draftKey, {
      ...(copy.state !== 'refused' && { unconfirmed: true }),
      ...(photosLost && { photosLost }),
    }),
  };
}

/** Gives `back` to their drafts, oldest first. One whose draft has a send out waits for the end of that send. */
function giveBack(state: CopyState, back: SendCopy[], kept: SendCopy[]): CopyState {
  const waits = ({ draftKey }: SendCopy) => state.sending[draftKey] !== undefined;
  const waiting = back.filter(waits).map((copy) => ({ ...copy, returning: true as const }));
  const now = back.filter((copy) => !waits(copy)).reverse();
  return { ...now.reduce(giveBackOne, state), copies: byId([...kept, ...waiting]) };
}

/** The transcript page is gone. What it had not settled goes back, except what the daemon has queued. */
export function afterPageLoss(state: CopyState): CopyState {
  const copies = Object.values(state.copies);
  const queued = copies.filter((copy) => copy.state === 'queued').map((copy) => ({ ...copy, left: true as const }));
  return giveBack(
    state,
    copies.filter((copy) => copy.state !== 'queued'),
    queued,
  );
}

/** What the page says of a chat's sends. One it does not list is settled; one of an earlier page may turn out unsent. */
export function afterReport(state: CopyState, draftKey: string, sends: readonly EmbedUnsettledSend[]): CopyState {
  const back: SendCopy[] = [];
  const kept: SendCopy[] = [];
  for (const copy of Object.values(state.copies)) {
    const now = sends.find(({ id }) => id === copy.id);
    if (copy.draftKey !== draftKey || copy.returning) kept.push(copy);
    else if (now && now.state !== 'delivered') {
      (copy.left && now.state !== 'queued' ? back : kept).push({ ...copy, ...now });
    }
  }
  return withArrived(giveBack(state, back, kept), draftKey, sends);
}

/** The daemon has the message that is back in this draft: the draft goes. In its queue, it is a copy again. */
function withArrived(state: CopyState, draftKey: string, sends: readonly EmbedUnsettledSend[]): CopyState {
  const sent = state.sentAs[draftKey];
  const now = sent && sends.find(({ key }) => key === sent.key);
  if (!now || (now.state !== 'delivered' && now.state !== 'queued')) return state;
  const { photosLost } = sent;
  const draft = state.drafts[draftKey] ?? EMPTY;
  const copy: SendCopy = { ...now, draftKey, draft, left: true, ...(photosLost && { photosLost }) };
  return {
    ...state,
    drafts: without(state.drafts, draftKey),
    sentAs: without(state.sentAs, draftKey),
    notices: without(state.notices, draftKey),
    copies: now.state === 'queued' ? { ...state.copies, [now.id]: copy } : state.copies,
  };
}

/** The draft's send is over: what waited for that goes back now. */
export function withoutSending(state: CopyState, draftKey: string): CopyState {
  const over = { ...state, sending: without(state.sending, draftKey) };
  const returns = (copy: SendCopy) => copy.returning === true && copy.draftKey === draftKey;
  const copies = Object.values(state.copies);
  if (!copies.some(returns)) return over;
  return giveBack(
    over,
    copies.filter(returns).map(({ returning: _, ...copy }) => copy),
    copies.filter((copy) => !returns(copy)),
  );
}

/** The text that went out, with its quote and references, and what was written since: after it, or on from its end. */
function returnedText({ draft, content }: Outgoing, now: string): string {
  const sent = draft.text.trim();
  const text = now.trimStart();
  const apart = (since: string) => [content, since].filter(Boolean).join('\n\n');
  if (!sent || !text.startsWith(sent)) return apart(now === draft.text ? '' : now);
  const rest = text.slice(sent.length);
  return content.endsWith(sent) ? content + rest : apart(rest.trim());
}

/** The draft's send ended without the message being in: it is back once, ahead of what was written since. */
export function afterFailedSend(state: CopyState, draftKey: string, unsure = false): CopyState {
  const out = state.sending[draftKey];
  if (!out) return state;
  const now = state.drafts[draftKey] ?? EMPTY;
  const written = since(now, out.draft);
  const same = isEmpty(written) && (!out.edited || isEmpty(now));
  const sent = out.sent && {
    ...out.sent,
    ...(out.photosLost && { photosLost: true as const }),
    unsure: unsure || undefined,
  };
  const draft = { text: returnedText(out, now.text), images: [...out.draft.images, ...written.images] };
  const sentAs = same && sent ? { ...state.sentAs, [draftKey]: sent } : without(state.sentAs, draftKey);
  return withoutSending({ ...state, drafts: withDraft(state.drafts, draftKey, draft), sentAs }, draftKey);
}
