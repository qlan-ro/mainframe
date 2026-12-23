import { attempt, clear, type MessageDraft } from '@qlan-ro/mainframe-client-core/sessions/message-attempt';
import { create } from 'zustand';
import { useCloudAccount } from '../cloud/account';
import { createRequestId } from './request-id';

const useDrafts = create<Record<string, MessageDraft>>(() => ({}));

useCloudAccount.subscribe((next, prior) => {
  if (next.account !== prior.account) useDrafts.setState({}, true);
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
  useDrafts.setState((all) => {
    if (!(key in all)) return all;
    const next = { ...all };
    delete next[key];
    return next;
  }, true);
}

export function keepDrafts(allowed: (scope: string[]) => boolean) {
  useDrafts.setState((all) => {
    const next = Object.fromEntries(Object.entries(all).filter(([key]) => allowed(JSON.parse(key) as string[])));
    return Object.keys(next).length === Object.keys(all).length ? all : next;
  }, true);
}
