import type { EmbedUnsettledSend } from '@qlan-ro/mainframe-client-core/embed/unsettled-send';
import type { SelectedImage } from '../components/chat/Composer';

export type ComposerDraft = { text: string; images: SelectedImage[] };

/** A sent message that is not settled: the phone's own copy, kept until the transcript page says it is. */
export interface SendCopy extends EmbedUnsettledSend {
  /** The draft it came from, and goes back to. */
  draftKey: string;
  draft: ComposerDraft;
  /** Its page is gone, and the daemon had it queued: the next page of its chat says what became of it. */
  left?: true;
  /** The app restarted: its photos are gone, so it is no longer the message its key was for. */
  photosLost?: true;
}

/** The key a draft went out under, and what went out. Sent again as it was, it is the same message. */
export type SentAs = { key: string; content: string };

export interface CopyState {
  drafts: Record<string, ComposerDraft>;
  sentAs: Record<string, SentAs>;
  copies: Record<string, SendCopy>;
  /** Drafts holding a message whose delivery is unknown, until their composer has said so. */
  unconfirmed: Record<string, true>;
}

export const joinDrafts = (first: ComposerDraft, second: ComposerDraft): ComposerDraft => ({
  text: [first.text, second.text].filter(Boolean).join('\n\n'),
  images: [...first.images, ...second.images],
});

const byId = (copies: SendCopy[]) => Object.fromEntries(copies.map((copy) => [copy.id, copy]));

/** Puts copies back in their drafts, oldest first, ahead of what was written since. Joined with anything, one is a new message. */
function giveBack(state: CopyState, back: SendCopy[], kept: SendCopy[]): CopyState {
  const drafts = { ...state.drafts };
  const sentAs = { ...state.sentAs };
  const unconfirmed = { ...state.unconfirmed };
  for (const { draftKey, draft, key, photosLost, ...copy } of [...back].reverse()) {
    if (copy.state !== 'refused') unconfirmed[draftKey] = true;
    if (!draft.text && !draft.images.length) continue;
    const since = drafts[draftKey];
    drafts[draftKey] = since ? joinDrafts(draft, since) : draft;
    if (since || photosLost) delete sentAs[draftKey];
    else sentAs[draftKey] = { key, content: draft.text };
  }
  return { drafts, sentAs, unconfirmed, copies: byId(kept) };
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
    if (copy.draftKey !== draftKey) kept.push(copy);
    else if (now) (copy.left && now.state !== 'queued' ? back : kept).push({ ...copy, ...now });
  }
  return giveBack(state, back, kept);
}
