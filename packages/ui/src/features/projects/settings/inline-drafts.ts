import { create } from 'zustand';

/** What is typed over a saved text. Kept in memory, so leaving the page loses nothing. */
export interface InlineDraft {
  text: string;
  base: string;
  noteId?: string;
}

const useDrafts = create<Record<string, InlineDraft | undefined>>(() => ({}));

export const useInlineDraft = (key: string) => useDrafts((s) => s[key]);
export const peekDraft = (key: string) => useDrafts.getState()[key];
export const putDraft = (key: string, draft?: InlineDraft) => useDrafts.setState({ [key]: draft });

/** Runs a save and forgets the draft it sent, unless more was typed meanwhile. */
export async function saveDraft(key: string, save: () => Promise<void>) {
  const sent = peekDraft(key);
  await save();
  if (peekDraft(key) === sent) putDraft(key);
}
