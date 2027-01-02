import * as Crypto from 'expo-crypto';
import { updateDraft, useComposerDrafts } from './composer-drafts';
import { joinDrafts, sameDraft, without, type ComposerDraft, type OpenEdit } from './send-copies';

export const useOpenEdit = (key: string): OpenEdit | undefined => useComposerDrafts((s) => s.edits[key]);
export const openEdit = (key: string): OpenEdit | undefined => useComposerDrafts.getState().edits[key];

/** Opens a waiting message in the message box, in place of an edit that is open there. */
export function startEdit(key: string, { messageId, content }: { messageId: string; content: string }) {
  const draft = { text: content, images: [] };
  const edit: OpenEdit = { id: Crypto.randomUUID(), messageId, saved: { text: content }, draft };
  useComposerDrafts.setState(({ edits }) => ({ edits: { ...edits, [key]: edit } }));
}

/** Uncovers the draft. It gets the pictures of the edit, and all of it with `keep`. */
export function endEdit(key: string, keep = false) {
  const edit = openEdit(key);
  if (!edit) return;
  const { images } = edit.draft;
  updateDraft(key, (draft) => joinDrafts(draft, keep ? edit.draft : { text: '', images }));
  useComposerDrafts.setState(({ edits }) => ({ edits: without(edits, key) }));
}

/** The worker has the edit as it was in `saved`. What was changed since stays open, as a change to that. */
export function settleEdit(key: string, saved: OpenEdit) {
  const edit = openEdit(key);
  if (edit?.id !== saved.id) return;
  if (sameDraft(edit.draft, saved.draft)) return endEdit(key);
  const { text, quote } = saved.draft;
  useComposerDrafts.setState(({ edits }) => ({ edits: { ...edits, [key]: { ...edit, saved: { text, quote } } } }));
}

/** Changes what the message box shows: the open edit, else the draft. */
export function updateContent(key: string, change: (content: ComposerDraft) => ComposerDraft) {
  const edit = openEdit(key);
  if (!edit) return updateDraft(key, change);
  useComposerDrafts.setState(({ edits }) => ({ edits: { ...edits, [key]: { ...edit, draft: change(edit.draft) } } }));
}
