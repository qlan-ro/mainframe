import AsyncStorage from '@react-native-async-storage/async-storage';
import { attempt, clear, type MessageDraft } from '@qlan-ro/mainframe-client-core/sessions/message-attempt';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { useCloudAccount, type Account } from '../cloud/account';
import { createRequestId } from './request-id';

type Drafts = Record<string, MessageDraft>;

/** The attempt is kept with its text, so a retry after a restart can't be answered twice. */
const useDrafts = create<Drafts>()(
  persist((): Drafts => ({}), {
    name: 'shared-bot-drafts',
    storage: createJSONStorage(() => AsyncStorage),
    partialize: (all): Drafts => Object.fromEntries(Object.entries(all).filter(([, { text }]) => text)),
    merge: (persisted, current) => ({ ...(persisted as Drafts | undefined), ...current }),
  }),
);

function drop(isGone: (key: string) => boolean) {
  const run = () => {
    const all = useDrafts.getState();
    const left = Object.entries(all).filter(([key]) => !isGone(key));
    if (left.length < Object.keys(all).length) useDrafts.setState(Object.fromEntries(left), true);
  };
  run();
  if (useDrafts.persist.hasHydrated()) return;
  // The saved drafts are still being read, and would bring back what was just dropped.
  const stop = useDrafts.persist.onFinishHydration(() => {
    stop();
    run();
  });
}

const signedOut = new WeakSet<Account>();

export function keepVoiceDraft(account: Account, key: string, text: string) {
  if (!signedOut.has(account)) addToDraft(key, text);
}

useCloudAccount.subscribe((next, prior) => {
  if (prior.account && !next.account && !next.ended) {
    signedOut.add(prior.account);
    const { id } = prior.account.profile;
    drop((key) => JSON.parse(key)[0] === id);
  }
});

export function draftKey(profileId: string, projectId: string, membershipId: string, botId: string) {
  return JSON.stringify([profileId, projectId, membershipId, botId]);
}

export function useDraft(key: string) {
  return useDrafts((all) => all[key]?.text ?? '');
}

export function setDraft(key: string, text: string) {
  useDrafts.setState((all) => ({ ...all, [key]: { ...all[key], text } }));
}

/** Puts `text` after whatever is there. */
export function addToDraft(key: string, text: string) {
  setDraft(key, [useDrafts.getState()[key]?.text, text].filter(Boolean).join('\n\n'));
}

export function quoteInDraft(key: string, text: string) {
  addToDraft(key, `${text.trim().replace(/^/gm, '> ')}\n\n`);
}

export function attemptId(key: string) {
  const draft = attempt(useDrafts.getState()[key], createRequestId);
  useDrafts.setState((all) => ({ ...all, [key]: draft }));
  return draft.attempt.requestId;
}

export function clearDraft(key: string, sent: string) {
  useDrafts.setState((all) => {
    if (!all[key]) return all;
    const { [key]: draft, ...others } = all;
    const left = clear(draft, sent);
    return left ? { ...others, [key]: left } : others;
  }, true);
}

export function forgetDraft(key: string) {
  drop((other) => other === key);
}

export function keepDrafts(allowed: (scope: string[]) => boolean) {
  drop((key) => !allowed(JSON.parse(key) as string[]));
}
