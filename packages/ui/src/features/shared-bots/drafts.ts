import { attempt, clear, type MessageDraft } from '@qlan-ro/mainframe-client-core/sessions/message-attempt';
import { create } from 'zustand';
import { useCloudAccount } from '../cloud/account';

const useDrafts = create<Record<string, MessageDraft>>(() => ({}));

useCloudAccount.subscribe((next, previous) => {
  if (next.account !== previous.account) useDrafts.setState({}, true);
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

export function quoteInDraft(key: string, text: string) {
  const quoted = text.trim().replace(/^/gm, '> ');
  const typed = useDrafts.getState()[key]?.text ?? '';
  setDraft(key, `${typed.trim() ? `${typed.trimEnd()}\n\n` : ''}${quoted}\n\n`);
}

/** After whatever the message box already holds. */
export function addToDraft(key: string, text: string) {
  setDraft(key, [useDrafts.getState()[key]?.text, text].filter(Boolean).join('\n\n'));
}

export function attemptId(key: string) {
  const draft = attempt(useDrafts.getState()[key], () => crypto.randomUUID());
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
