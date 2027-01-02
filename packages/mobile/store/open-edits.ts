import * as Crypto from 'expo-crypto';
import { updateDraft, useComposerDrafts } from './composer-drafts';
import { joinDrafts, without, type ComposerDraft, type OpenEdit } from './send-copies';

export const useOpenEdit = (key: string): OpenEdit | undefined => useComposerDrafts((s) => s.edits[key]);
export const openEdit = (key: string): OpenEdit | undefined => useComposerDrafts.getState().edits[key];

/** Opens a waiting message in the message box, in place of an edit that is open there. */
export function startEdit(key: string, { messageId, content }: Pick<OpenEdit, 'messageId' | 'content'>) {
  const edit: OpenEdit = { id: Crypto.randomUUID(), messageId, content, draft: { text: content, images: [] } };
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

/** Changes what the message box shows: the open edit, else the draft. */
export function updateContent(key: string, change: (content: ComposerDraft) => ComposerDraft) {
  const edit = openEdit(key);
  if (!edit) return updateDraft(key, change);
  useComposerDrafts.setState(({ edits }) => ({ edits: { ...edits, [key]: { ...edit, draft: change(edit.draft) } } }));
}
