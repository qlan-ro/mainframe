import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import type { EmbedUnsettledSend } from '@qlan-ro/mainframe-client-core/embed/unsettled-send';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import {
  afterPageLoss,
  afterReport,
  joinDrafts,
  type ComposerDraft,
  type CopyState,
  type SendCopy,
  type SentAs,
} from './send-copies';
import { useServersStore } from './servers';

export type { ComposerDraft };

/** An ordinary send that is out and unanswered, with what its composer held. It outlives the screen it started on. */
type Sending = ComposerDraft & { key?: string };

interface ComposerDrafts extends CopyState {
  sending: Record<string, Sending | undefined>;
}

type StoredCopy = Omit<SendCopy, 'draft'> & { text: string };
interface Persisted {
  texts?: Record<string, string>;
  sentAs?: Record<string, SentAs>;
  copies?: StoredCopy[];
  /** Drafts whose delivery is unknown once the app starts again. */
  unconfirmed?: string[];
}

const EMPTY: ComposerDraft = { text: '', images: [] };
const NOTHING: ComposerDrafts = { drafts: {}, sending: {}, sentAs: {}, copies: {}, unconfirmed: {} };

const stored = ({ draft, ...copy }: SendCopy): StoredCopy => ({
  ...copy,
  text: draft.text,
  ...(draft.images.length > 0 && { photosLost: true as const }),
});

/** Text survives a restart. Photos stay in memory: their data is too large for this storage. */
function persisted({ drafts, sending, sentAs, copies, unconfirmed }: ComposerDrafts): Persisted {
  const out = Object.keys(sending).filter((key) => sending[key]?.key);
  return {
    texts: Object.fromEntries(Object.entries(drafts).flatMap(([key, { text }]) => (text ? [[key, text]] : []))),
    sentAs: Object.fromEntries(Object.entries(sentAs).filter(([key]) => !drafts[key]?.images.length)),
    copies: Object.values(copies).map(stored),
    unconfirmed: [...new Set([...Object.keys(unconfirmed), ...out])],
  };
}

/** The page ended with the app, so what it had not settled goes back like after any other page. */
function restored({ texts = {}, sentAs = {}, copies = [], unconfirmed = [] }: Persisted): CopyState {
  return afterPageLoss({
    drafts: Object.fromEntries(Object.entries(texts).map(([key, text]) => [key, { text, images: [] }])),
    sentAs,
    copies: Object.fromEntries(copies.map(({ text, ...copy }) => [copy.id, { ...copy, draft: { text, images: [] } }])),
    unconfirmed: Object.fromEntries(unconfirmed.map((key) => [key, true as const])),
  });
}

export const useComposerDrafts = create<ComposerDrafts>()(
  persist((): ComposerDrafts => NOTHING, {
    name: 'composer-drafts',
    storage: createJSONStorage(() => AsyncStorage),
    partialize: persisted,
    merge: (saved, current) => {
      const before = restored((saved ?? {}) as Persisted);
      const written = Object.keys(current.drafts);
      const sentAs = Object.fromEntries(Object.entries(before.sentAs).filter(([key]) => !written.includes(key)));
      return {
        ...current,
        drafts: { ...before.drafts, ...current.drafts },
        sentAs: { ...sentAs, ...current.sentAs },
        copies: { ...before.copies, ...current.copies },
        unconfirmed: { ...before.unconfirmed, ...current.unconfirmed },
      };
    },
  }),
);

/** `scope` is a chat id, or the new-session id and its project. */
export function composerDraftKey(serverId: string | null, ...scope: string[]) {
  return JSON.stringify([serverId, ...scope]);
}

export function useStoredDraft(key: string) {
  return useComposerDrafts((s) => s.drafts[key] ?? EMPTY);
}

const sameDraft = (a: ComposerDraft, b: ComposerDraft) =>
  a.text === b.text && a.images.length === b.images.length && a.images.every((image, at) => image === b.images[at]);

const without = <T>(record: Record<string, T>, key: string): Record<string, T> => {
  const { [key]: _, ...others } = record;
  return others;
};

/** Changes a draft. A changed one is a new message, so it drops the key it went out under. */
function changed(state: ComposerDrafts, key: string, change: (draft: ComposerDraft) => ComposerDraft) {
  const current = state.drafts[key] ?? EMPTY;
  const next = change(current);
  const others = without(state.drafts, key);
  return {
    drafts: next.text || next.images.length ? { ...others, [key]: next } : others,
    sentAs: sameDraft(current, next) ? state.sentAs : without(state.sentAs, key),
  };
}

export function updateDraft(key: string, change: (draft: ComposerDraft) => ComposerDraft) {
  useComposerDrafts.setState((state) => changed(state, key, change));
}

const minus = (sent: ComposerDraft) => (draft: ComposerDraft) => ({
  text: draft.text === sent.text ? '' : draft.text,
  images: draft.images.filter((image) => !sent.images.includes(image)),
});

/** Removes what was sent and keeps anything written or attached since. */
export function clearSentDraft(key: string, sent: ComposerDraft) {
  useComposerDrafts.setState((state) => {
    const { drafts, sentAs } = changed(state, key, minus(sent));
    return { drafts, sentAs: without(sentAs, key) };
  });
}

/** A new session got its chat: what is still unsent goes along. A draft whose own send is out stays with that send. */
export function carryDraft(from: string, to: string) {
  const rest = useComposerDrafts.getState().drafts[from];
  if (!rest || isDraftSending(from)) return;
  updateDraft(from, () => EMPTY);
  updateDraft(to, (draft) => joinDrafts(draft, rest));
}

export const useDraftSending = (key: string) => useComposerDrafts((s) => s.sending[key] !== undefined);
export const isDraftSending = (key: string) => useComposerDrafts.getState().sending[key] !== undefined;

/** `sent`: what the composer held as its send went out; nothing once the send is answered. */
export function setDraftSending(key: string, sent?: ComposerDraft) {
  useComposerDrafts.setState((s) => ({ sending: sent ? { ...s.sending, [key]: sent } : without(s.sending, key) }));
}

/** The key the draft's send goes out under: the one it had, when the same draft is sent again as it was. */
export function sendKey(draftKey: string, content: string): string {
  const { sentAs, sending } = useComposerDrafts.getState();
  const last = sentAs[draftKey];
  const key = last?.content === content ? last.key : Crypto.randomUUID();
  useComposerDrafts.setState({
    sentAs: { ...sentAs, [draftKey]: { key, content } },
    sending: { ...sending, [draftKey]: { ...(sending[draftKey] ?? EMPTY), key } },
  });
  return key;
}

/** The page has the message, unsettled: it moves from its composer to the phone's copies in one step. */
export function keepSendCopy(draftKey: string, draft: ComposerDraft, send: EmbedUnsettledSend) {
  useComposerDrafts.setState((state) => {
    const sent = state.sending[draftKey];
    const left = sent?.key === send.id ? changed(state, draftKey, minus(sent)) : state;
    return {
      drafts: left.drafts,
      sentAs: without(left.sentAs, draftKey),
      copies: { ...state.copies, [send.id]: { ...send, draftKey, draft } },
    };
  });
}

/** Drops the copies of the chat that the page no longer lists, and follows the others. */
export function reportSends(draftKey: string, sends: readonly EmbedUnsettledSend[]) {
  const state = useComposerDrafts.getState();
  if (Object.values(state.copies).some((copy) => copy.draftKey === draftKey))
    useComposerDrafts.setState(afterReport(state, draftKey, sends));
}

export function giveBackSends() {
  const state = useComposerDrafts.getState();
  if (Object.keys(state.copies).length > 0) useComposerDrafts.setState(afterPageLoss(state));
}

/** What a page opening this chat should report on: the daemon had it queued when an earlier page went. */
export const queuedCopies = (draftKey: string) =>
  Object.values(useComposerDrafts.getState().copies)
    .filter((copy) => copy.left && copy.draftKey === draftKey)
    .map(({ id, key }) => ({ id, key }));

export const useUnconfirmedDraft = (key: string) => useComposerDrafts((s) => s.unconfirmed[key] === true);
export const confirmDraftSeen = (key: string) =>
  useComposerDrafts.setState((s) => ({ unconfirmed: without(s.unconfirmed, key) }));

useServersStore.subscribe(({ servers }, previous) => {
  const removed = previous.servers.filter(({ id }) => !servers.some((server) => server.id === id));
  if (!removed.length) return;
  const stays = (key: string) => !removed.some(({ id }) => id === (JSON.parse(key) as string[])[0]);
  const staying = <T>(record: Record<string, T>) =>
    Object.fromEntries(Object.entries(record).filter(([key]) => stays(key)));
  useComposerDrafts.setState(({ drafts, sentAs, unconfirmed, copies }) => ({
    drafts: staying(drafts),
    sentAs: staying(sentAs),
    unconfirmed: staying(unconfirmed),
    copies: Object.fromEntries(Object.entries(copies).filter(([, { draftKey }]) => stays(draftKey))),
  }));
});
