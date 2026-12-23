import { create } from 'zustand';
import { useCloudAccount } from '../cloud/account';
import { createRequestId } from './request-id';

type Draft = { text: string; attempt?: { requestId: string; text: string } };

const useDrafts = create<Record<string, Draft>>(() => ({}));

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
  const draft = useDrafts.getState()[key] ?? { text: '' };
  if (draft.attempt?.text === draft.text) return draft.attempt.requestId;
  const attempt = { requestId: createRequestId(), text: draft.text };
  useDrafts.setState((all) => ({ ...all, [key]: { ...draft, attempt } }));
  return attempt.requestId;
}

export function clearDraft(key: string, sent: string) {
  useDrafts.setState((all) => {
    const draft = all[key];
    if (!draft) return all;
    const next = { ...all };
    if (draft.text === sent) delete next[key];
    else next[key] = { text: draft.text };
    return next;
  }, true);
}
