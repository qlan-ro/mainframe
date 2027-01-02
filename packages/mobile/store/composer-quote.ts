import { create } from 'zustand';
import { composerDraftKey } from './composer-drafts';
import { updateContent } from './open-edits';
import { useServersStore } from './servers';

/** Counts the quotes the person asked for: each one takes them to the message box. */
export const useQuotesAsked = create(() => ({ asked: 0 }));

/** Puts a quote into the message that is being written in its chat. */
export function setComposerQuote(chatId: string, quote: string): void {
  const key = composerDraftKey(useServersStore.getState().activeId, chatId);
  updateContent(key, (content) => ({ ...content, quote }));
  useQuotesAsked.setState(({ asked }) => ({ asked: asked + 1 }));
}
