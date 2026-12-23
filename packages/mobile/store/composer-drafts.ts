import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { SelectedImage } from '../components/chat/Composer';
import { useServersStore } from './servers';

export type ComposerDraft = { text: string; images: SelectedImage[] };

interface ComposerDrafts {
  drafts: Record<string, ComposerDraft>;
  /** Drafts whose ordinary send is out and unanswered. The send outlives the screen it started on. */
  sending: Record<string, boolean>;
  /** Failed messages only the transcript page shows, by its id for them. They belong to the draft `key`. */
  failedSends: Record<string, { key: string; draft: ComposerDraft }>;
}

type Persisted = { texts?: Record<string, string> };

const EMPTY: ComposerDraft = { text: '', images: [] };

const joinDrafts = (first: ComposerDraft, second: ComposerDraft): ComposerDraft => ({
  text: [first.text, second.text].filter(Boolean).join('\n\n'),
  images: [...first.images, ...second.images],
});

/** The drafts with each failed message put back, oldest first, ahead of what was written since. */
function withFailedSends({ drafts, failedSends }: Pick<ComposerDrafts, 'drafts' | 'failedSends'>) {
  const joined = { ...drafts };
  for (const { key, draft } of Object.values(failedSends).reverse())
    joined[key] = joinDrafts(draft, joined[key] ?? EMPTY);
  return joined;
}

/** Text survives a restart. Photos stay in memory: their data is too large for this storage. */
export const useComposerDrafts = create<ComposerDrafts>()(
  persist((): ComposerDrafts => ({ drafts: {}, sending: {}, failedSends: {} }), {
    name: 'composer-drafts',
    storage: createJSONStorage(() => AsyncStorage),
    partialize: (state): Persisted => ({
      texts: Object.fromEntries(
        Object.entries(withFailedSends(state)).flatMap(([key, { text }]) => (text ? [[key, text]] : [])),
      ),
    }),
    merge: (persisted, current) => {
      const texts = Object.entries((persisted as Persisted | undefined)?.texts ?? {});
      const restored = Object.fromEntries(texts.map(([key, text]) => [key, { text, images: [] }]));
      return { ...current, drafts: { ...restored, ...current.drafts } };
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

export function updateDraft(key: string, change: (draft: ComposerDraft) => ComposerDraft) {
  useComposerDrafts.setState(({ drafts }) => {
    const { [key]: current = EMPTY, ...others } = drafts;
    const next = change(current);
    return { drafts: next.text || next.images.length ? { ...others, [key]: next } : others };
  });
}

/** Removes what was sent and keeps anything written or attached since. */
export function clearSentDraft(key: string, sent: ComposerDraft) {
  updateDraft(key, ({ text, images }) => ({
    text: text === sent.text ? '' : text,
    images: images.filter((image) => !sent.images.includes(image)),
  }));
}

/** A new session got its chat: what is still unsent goes along. A draft whose own send is out stays with that send. */
export function carryDraft(from: string, to: string) {
  const rest = useComposerDrafts.getState().drafts[from];
  if (!rest || isDraftSending(from)) return;
  updateDraft(from, () => EMPTY);
  updateDraft(to, (draft) => joinDrafts(draft, rest));
}

export function keepFailedSend(id: string, key: string, draft: ComposerDraft) {
  useComposerDrafts.setState(({ failedSends }) => ({ failedSends: { ...failedSends, [id]: { key, draft } } }));
}

/** Drops the failed messages of the draft `key` that the page no longer has: they were sent, or removed there. */
export function dropFailedSends(key: string, present: readonly string[]) {
  const { failedSends } = useComposerDrafts.getState();
  const kept = Object.entries(failedSends).filter(([id, failed]) => failed.key !== key || present.includes(id));
  if (kept.length === Object.keys(failedSends).length) return;
  useComposerDrafts.setState({ failedSends: Object.fromEntries(kept) });
}

export function restoreFailedSends() {
  if (Object.keys(useComposerDrafts.getState().failedSends).length === 0) return;
  useComposerDrafts.setState((state) => ({ drafts: withFailedSends(state), failedSends: {} }));
}

export const useDraftSending = (key: string) => useComposerDrafts((s) => s.sending[key] === true);
export const isDraftSending = (key: string) => useComposerDrafts.getState().sending[key] === true;

export function setDraftSending(key: string, sending: boolean) {
  useComposerDrafts.setState((s) => ({ sending: { ...s.sending, [key]: sending } }));
}

useServersStore.subscribe(({ servers }, previous) => {
  const removed = previous.servers.filter(({ id }) => !servers.some((server) => server.id === id));
  if (!removed.length) return;
  const stays = (key: string) => !removed.some(({ id }) => id === (JSON.parse(key) as string[])[0]);
  useComposerDrafts.setState(({ drafts, failedSends }) => ({
    drafts: Object.fromEntries(Object.entries(drafts).filter(([key]) => stays(key))),
    failedSends: Object.fromEntries(Object.entries(failedSends).filter(([, { key }]) => stays(key))),
  }));
});
