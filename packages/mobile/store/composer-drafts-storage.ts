/** What of the drafts survives a restart: text and keys. Photos stay in memory: their data is too large for this storage. */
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
  type Outgoing,
  type SendCopy,
} from './send-copies';

type Stored<T extends { draft: ComposerDraft }> = Omit<T, 'draft'> & { text: string };

export interface PersistedDrafts extends Partial<Pick<CopyState, 'sentAs' | 'notices'>> {
  texts?: Record<string, string>;
  sending?: Record<string, Stored<Outgoing>>;
  copies?: Stored<SendCopy>[];
}

const stored = <T extends { draft: ComposerDraft }>({ draft, ...send }: T): Stored<T> => ({
  ...send,
  text: draft.text,
  ...(draft.images.length > 0 && { photosLost: true as const }),
});
const reread = <T extends { draft: ComposerDraft }>({ text, ...send }: Stored<T>) =>
  ({ ...send, draft: { text, images: [] } }) as unknown as T;

const mapped = <T, R>(record: Record<string, T>, change: (value: T, key: string) => R | undefined) =>
  Object.fromEntries(
    Object.entries(record).flatMap(([key, value]) => {
      const next = change(value, key);
      return next === undefined ? [] : [[key, next] as const];
    }),
  );

export function persistedDrafts({ drafts, sending, sentAs, copies, notices }: CopyState): PersistedDrafts {
  const photos = Object.keys(drafts).filter((key) => drafts[key]?.images.length);
  return {
    texts: mapped(drafts, ({ text }) => text || undefined),
    sending: mapped(sending, (out) => (out && (out.content || !isEmpty(out.draft)) ? stored(out) : undefined)),
    sentAs: mapped(sentAs, (sent, key) => (photos.includes(key) ? { ...sent, photosLost: true as const } : sent)),
    copies: Object.values(copies).map(stored),
    notices: photos.reduce(
      (all, key) => noted(all, key, { photosLost: true, ...(sentAs[key] && { unconfirmed: true }) }),
      notices,
    ),
  };
}

/** The page and every send ended with the app, so what was not settled goes back like after any other page. */
function restored({ texts = {}, sending = {}, sentAs = {}, copies = [], notices = {} }: PersistedDrafts): CopyState {
  const state: CopyState = {
    drafts: mapped(texts, (text) => ({ text, images: [] })),
    sending: mapped(sending, (out) => reread<Outgoing>(out)),
    sentAs,
    copies: Object.fromEntries(copies.map((copy) => [copy.id, reread<SendCopy>(copy)])),
    notices: Object.entries(sending).reduce(
      (all, [key, { sent, photosLost }]) =>
        noted(all, key, { ...(sent && { unconfirmed: true }), ...(photosLost && { photosLost }) }),
      notices,
    ),
  };
  return afterPageLoss(Object.keys(sending).reduce((all, key) => afterFailedSend(all, key, false), state));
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
    sentAs,
    sending: current.sending,
    copies: { ...before.copies, ...current.copies },
    notices: { ...before.notices, ...current.notices },
  };
}
