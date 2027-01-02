/** What of the drafts survives a restart: all of it. Photos are files: their data is too large for this storage. */
import { readPhoto, storedPhoto, type StoredPhoto } from './draft-photos';
import {
  afterFailedSend,
  afterPageLoss,
  isEmpty,
  joinDrafts,
  noted,
  since,
  without,
  type ComposerDraft,
  type CopyState,
  type OpenEdit,
  type Outgoing,
  type SendCopy,
} from './send-copies';

type StoredDraft = Omit<ComposerDraft, 'images'> & { images?: StoredPhoto[] };
/** `text`: a draft as the app stored it before it kept photos. */
type Stored<T extends { draft: ComposerDraft }> = Omit<T, 'draft'> & { draft?: StoredDraft; text?: string };

export interface PersistedDrafts extends Partial<Pick<CopyState, 'sentAs' | 'notices'>> {
  drafts?: Record<string, StoredDraft>;
  edits?: Record<string, Stored<OpenEdit>>;
  /** The drafts as the app stored them before it kept photos. */
  texts?: Record<string, string>;
  sending?: Record<string, Stored<Outgoing>>;
  copies?: Stored<SendCopy>[];
}

const storedDraft = ({ images, ...draft }: ComposerDraft): StoredDraft => ({
  ...draft,
  ...(images.length > 0 && { images: images.map(storedPhoto) }),
});
const stored = <T extends { draft: ComposerDraft }>(held: T): Stored<T> => ({
  ...held,
  draft: storedDraft(held.draft),
});

function readDraft({ images = [], ...draft }: StoredDraft) {
  const found = images.map(readPhoto).filter((image) => image !== undefined);
  return {
    draft: { ...draft, images: found },
    ...(found.length < images.length && { photosLost: true as const }),
  };
}
const reread = <T extends { draft: ComposerDraft }>({ text = '', draft = { text }, ...held }: Stored<T>) =>
  ({ ...held, ...readDraft(draft) }) as unknown as T;

const mapped = <T, R>(record: Record<string, T>, change: (value: T, key: string) => R | undefined) =>
  Object.fromEntries(
    Object.entries(record).flatMap(([key, value]) => {
      const next = change(value, key);
      return next === undefined ? [] : [[key, next] as const];
    }),
  );

export function persistedDrafts({ drafts, edits, sending, sentAs, copies, notices }: CopyState): PersistedDrafts {
  return {
    drafts: mapped(drafts, storedDraft),
    edits: mapped(edits, stored),
    sending: mapped(sending, (out) => (out && (out.content || !isEmpty(out.draft)) ? stored(out) : undefined)),
    sentAs,
    copies: Object.values(copies).map(stored),
    notices,
  };
}

/** The page and every send ended with the app, so what was not settled goes back like after any other page. */
function restored(saved: PersistedDrafts): CopyState {
  const { texts = {}, edits = {}, sentAs = {}, copies = [], notices = {} } = saved;
  const read = mapped(saved.drafts ?? mapped(texts, (text) => ({ text })), readDraft);
  const sending = mapped(saved.sending ?? {}, (out) => reread<Outgoing>(out));
  const lost = Object.keys(read).filter((key) => read[key]?.photosLost);
  const ofDrafts = lost.reduce(
    (all, key) => noted(all, key, { photosLost: true, ...(sentAs[key] && { unconfirmed: true }) }),
    notices,
  );
  const state: CopyState = {
    drafts: mapped(read, ({ draft }) => (isEmpty(draft) ? undefined : draft)),
    edits: mapped(edits, (edit) => reread<OpenEdit>(edit)),
    sending,
    sentAs: mapped(sentAs, (sent, key) => (lost.includes(key) ? { ...sent, photosLost: true as const } : sent)),
    copies: Object.fromEntries(copies.map((copy) => [copy.id, reread<SendCopy>(copy)])),
    notices: Object.entries(sending).reduce(
      (all, [key, { sent, photosLost }]) =>
        noted(all, key, { ...(sent && { unconfirmed: true }), ...(photosLost && { photosLost }) }),
      ofDrafts,
    ),
  };
  return afterPageLoss(Object.keys(sending).reduce((all, key) => afterFailedSend(all, key, true), state));
}

/** What was stored, with what was written before it could be read: that comes after it, and makes it a new message. */
export function withStored(current: CopyState, saved: PersistedDrafts): CopyState {
  const before = restored(saved);
  const drafts = { ...before.drafts, ...current.drafts };
  let sentAs = { ...before.sentAs, ...current.sentAs };
  for (const [key, written] of Object.entries(current.drafts)) {
    const stored = before.drafts[key];
    if (before.sentAs[key]) sentAs = without(sentAs, key);
    if (!stored) continue;
    const out = current.sending[key];
    drafts[key] = joinDrafts(stored, out ? since(written, out.draft) : written);
    sentAs = without(sentAs, key);
  }
  return {
    drafts,
    edits: { ...before.edits, ...current.edits },
    sentAs,
    sending: current.sending,
    copies: { ...before.copies, ...current.copies },
    notices: { ...before.notices, ...current.notices },
  };
}
