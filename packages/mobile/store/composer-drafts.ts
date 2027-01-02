import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import type { EmbedEarlierSend, EmbedUnsettledSend } from '@qlan-ro/mainframe-client-core/embed/unsettled-send';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { persistedDrafts, withStored, type PersistedDrafts } from './composer-drafts-storage';
import { dropPhoto, keepOnlyPhotos } from './draft-photos';
import {
  EMPTY,
  afterFailedSend,
  afterPageLoss,
  afterReport,
  isChanged,
  isEmpty,
  joinDrafts,
  sameDraft,
  since,
  withDraft,
  without,
  withoutSending,
  type ComposerDraft,
  type CopyState,
  type SentAs,
} from './send-copies';
import { useServersStore } from './servers';

export type { ComposerDraft };

const NOTHING: CopyState = { drafts: {}, edits: {}, sending: {}, sentAs: {}, copies: {}, notices: {} };

export const useComposerDrafts = create<CopyState>()(
  persist((): CopyState => NOTHING, {
    name: 'composer-drafts',
    storage: createJSONStorage(() => AsyncStorage),
    partialize: persistedDrafts,
    merge: (saved, current) => withStored(current, (saved ?? {}) as PersistedDrafts),
  }),
);

const photosOf = ({ drafts, edits, sending, copies }: CopyState) =>
  new Set(
    [
      ...Object.values(drafts),
      ...[edits, sending, copies].flatMap((held) => Object.values(held).map((one) => one?.draft)),
    ].flatMap((draft) => draft?.images ?? []),
  );

useComposerDrafts.subscribe((state, before) => {
  const held = photosOf(state);
  for (const photo of photosOf(before)) if (!held.has(photo)) dropPhoto(photo);
});
useComposerDrafts.persist.onFinishHydration((state) => keepOnlyPhotos([...photosOf(state)]));

/** `scope` is a chat id, or the new-session id and its project. */
export function composerDraftKey(serverId: string | null, ...scope: string[]) {
  return JSON.stringify([serverId, ...scope]);
}

export function useStoredDraft(key: string) {
  return useComposerDrafts((s) => s.drafts[key] ?? EMPTY);
}

/** Changes a draft. A changed one is a new message, so it drops the key it went out under. */
export function updateDraft(key: string, change: (draft: ComposerDraft) => ComposerDraft) {
  useComposerDrafts.setState(({ drafts, sentAs, sending }) => {
    const current = drafts[key] ?? EMPTY;
    const next = change(current);
    if (sameDraft(current, next)) return { drafts: withDraft(drafts, key, next) };
    const out = sending[key];
    return {
      drafts: withDraft(drafts, key, next),
      sentAs: without(sentAs, key),
      ...(out && { sending: { ...sending, [key]: { ...out, edited: true } } }),
    };
  });
}

/** A new session got its chat: what is still unsent goes along. What a send has out stays with that send. */
export function carryDraft(from: string, to: string) {
  const { drafts, sending } = useComposerDrafts.getState();
  const out = sending[from];
  const sent = out?.draft ?? EMPTY;
  const rest = since(drafts[from] ?? EMPTY, sent);
  if (isEmpty(rest)) return;
  updateDraft(to, (draft) => joinDrafts(draft, rest));
  updateDraft(from, () => sent);
  // Only the sent message is left, so it is still the same one if it comes back.
  if (out) useComposerDrafts.setState((s) => ({ sending: { ...s.sending, [from]: { ...out, edited: undefined } } }));
}

export const useDraftSending = (key: string) => useComposerDrafts((s) => s.sending[key] !== undefined);
export const isDraftSending = (key: string) => useComposerDrafts.getState().sending[key] !== undefined;

/** The composer's message goes out: `draft` is what it held, `content` the text that is sent. */
export function startSend(key: string, draft: ComposerDraft, content: string) {
  useComposerDrafts.setState(({ sending, sentAs }) => ({
    sending: { ...sending, [key]: { draft, content, sent: sentAs[key] } },
    sentAs: without(sentAs, key),
  }));
}

/** The message is no longer the composer's: it is removed, and what was written or attached since stays. */
export function finishSend(key: string) {
  useComposerDrafts.setState((state) => {
    const out = state.sending[key];
    if (!out) return state;
    const drafts = withDraft(state.drafts, key, since(state.drafts[key] ?? EMPTY, out.draft));
    return withoutSending({ ...state, drafts }, key);
  });
}

export function failSend(key: string, unsure = false) {
  useComposerDrafts.setState((state) => afterFailedSend(state, key, unsure));
}

const isAgain = (last: SentAs | undefined, content: string, chatId?: string) =>
  last !== undefined && !last.photosLost && last.content === content && last.chatId === chatId;

/** Whether the message the draft has out already went out, to this chat if one is given, and is unchanged: it keeps its key. */
export function isSentAgain(draftKey: string, chatId?: string): boolean {
  const out = useComposerDrafts.getState().sending[draftKey];
  return out !== undefined && isAgain(out.sent, out.content, chatId ?? out.sent?.chatId);
}

/** What the draft's send goes out as: under the key it had, when the same message is sent again as it was. */
export function sendAs(draftKey: string, content: string, chatId?: string): SentAs {
  const { sentAs, sending } = useComposerDrafts.getState();
  const out = sending[draftKey];
  const last = out ? out.sent : sentAs[draftKey];
  const sent =
    last && isAgain(last, content, chatId) ? last : { key: Crypto.randomUUID(), content, ...(chatId && { chatId }) };
  useComposerDrafts.setState(
    out ? { sending: { ...sending, [draftKey]: { ...out, sent } } } : { sentAs: { ...sentAs, [draftKey]: sent } },
  );
  return sent;
}

/** Its photos are uploaded: the same message sent again names the same files. */
export function keepUploads(draftKey: string, key: string, attachmentIds: string[]) {
  useComposerDrafts.setState(({ sentAs, sending }) => {
    const out = sending[draftKey];
    if (out?.sent?.key === key) {
      return { sending: { ...sending, [draftKey]: { ...out, sent: { ...out.sent, attachmentIds } } } };
    }
    const sent = sentAs[draftKey];
    return sent?.key === key ? { sentAs: { ...sentAs, [draftKey]: { ...sent, attachmentIds } } } : {};
  });
}

/** The page has the message, unsettled: it moves from its composer to the phone's copies in one step. */
export function keepSendCopy(draftKey: string, draft: ComposerDraft, send: EmbedUnsettledSend) {
  useComposerDrafts.setState((state) => {
    const copies = { ...state.copies, [send.id]: { ...send, draftKey, draft } };
    const out = state.sending[draftKey];
    if (out?.sent?.key !== send.id) return { copies };
    return {
      copies,
      drafts: withDraft(state.drafts, draftKey, since(state.drafts[draftKey] ?? EMPTY, out.draft)),
      sending: { ...state.sending, [draftKey]: { draft: EMPTY, content: '' } },
    };
  });
}

/** Follows the messages of a chat as its page reports them. */
export function reportSends(draftKey: string, sends: readonly EmbedUnsettledSend[]) {
  const state = useComposerDrafts.getState();
  if (state.sentAs[draftKey] || Object.values(state.copies).some((copy) => copy.draftKey === draftKey))
    useComposerDrafts.setState(afterReport(state, draftKey, sends));
}

export function giveBackSends() {
  const state = useComposerDrafts.getState();
  if (Object.keys(state.copies).length > 0) useComposerDrafts.setState(afterPageLoss(state));
}

/** What a page opening this chat should report on: messages an earlier page left with the daemon, or that came back. */
export function earlierSends(draftKey: string): EmbedEarlierSend[] {
  const { copies, sentAs } = useComposerDrafts.getState();
  const left = Object.values(copies).filter((copy) => copy.left && copy.draftKey === draftKey);
  const back = sentAs[draftKey];
  return [
    ...left.map(({ id, key }) => ({ id, key })),
    ...(back ? [{ id: back.key, key: back.key, returned: true as const }] : []),
  ];
}

export const useDraftNotice = (key: string) => useComposerDrafts((s) => s.notices[key]);
export const noticeSeen = (key: string) => useComposerDrafts.setState((s) => ({ notices: without(s.notices, key) }));

function workerId(key: string) {
  return (JSON.parse(key) as string[])[0];
}

export function hasUnsentMessages(serverId: string) {
  const { drafts, edits, sending, copies } = useComposerDrafts.getState();
  const belongs = (key: string) => workerId(key) === serverId;
  return (
    Object.keys(drafts).some(belongs) ||
    Object.entries(edits).some(([key, edit]) => belongs(key) && isChanged(edit)) ||
    Object.values(copies).some(
      ({ draftKey, state }) => belongs(draftKey) && (state === 'refused' || state === 'unknown' || state === 'sending'),
    ) ||
    Object.entries(sending).some(([key, out]) => belongs(key) && out && (out.content || !isEmpty(out.draft)))
  );
}

useServersStore.subscribe(({ servers }, previous) => {
  const removed = previous.servers.filter(({ id }) => !servers.some((server) => server.id === id));
  if (!removed.length) return;
  const stays = (key: string) => !removed.some(({ id }) => id === workerId(key));
  const staying = <T>(record: Record<string, T>) =>
    Object.fromEntries(Object.entries(record).filter(([key]) => stays(key)));
  useComposerDrafts.setState(({ drafts, edits, sending, sentAs, notices, copies }) => ({
    drafts: staying(drafts),
    edits: staying(edits),
    sending: staying(sending),
    sentAs: staying(sentAs),
    notices: staying(notices),
    copies: Object.fromEntries(Object.entries(copies).filter(([, { draftKey }]) => stays(draftKey))),
  }));
});

export function moveWorkerDrafts(from: string, to: string) {
  function move(key: string) {
    const [worker, ...scope] = JSON.parse(key) as string[];
    return worker === from ? composerDraftKey(to, ...scope) : key;
  }
  const rekey = <T>(record: Record<string, T>) =>
    Object.fromEntries(Object.entries(record).map(([key, value]) => [move(key), value]));
  useComposerDrafts.setState((state) => {
    // Completions from the old connection can only settle sends under the old key.
    const settled = Object.keys(state.sending)
      .filter((key) => move(key) !== key)
      .reduce((all, key) => afterFailedSend(all, key, true), state);
    return {
      drafts: rekey(settled.drafts),
      edits: rekey(settled.edits),
      sending: settled.sending,
      sentAs: rekey(settled.sentAs),
      notices: rekey(settled.notices),
      copies: Object.fromEntries(
        Object.entries(settled.copies).map(([id, copy]) => [id, { ...copy, draftKey: move(copy.draftKey) }]),
      ),
    };
  });
}
