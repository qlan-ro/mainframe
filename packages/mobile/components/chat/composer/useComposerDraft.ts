import { useCallback, useEffect, useRef, useState, type SetStateAction } from 'react';
import type { SelectedImage } from '../Composer';
import type { QueuedDraft } from './queued-draft';
import { updateDraft, useStoredDraft, type ComposerDraft } from '../../../store/composer-drafts';
import { useComposerQuoteStore } from '../../../store/composer-quote';

export type EditMark = ComposerDraft & { quote: string | null; session: number };

interface Options {
  isEditing: boolean;
  prefillText?: string | null;
  onPrefillConsumed?: () => void;
  copiedDraft?: QueuedDraft | null;
  onCopiedDraftConsumed?: () => void;
  focus: () => void;
}

const join = (...parts: string[]) => parts.filter(Boolean).join('\n\n');
const resolve = <T>(action: SetStateAction<T>, current: T) =>
  typeof action === 'function' ? (action as (value: T) => T)(current) : action;

/** The stored draft, or the queued edit laid over it while one is open. */
function useContent(key: string, isEditing: boolean) {
  const draft = useStoredDraft(key);
  const [edit, setEdit] = useState<ComposerDraft | null>(null);
  const openEdit = useRef<ComposerDraft | null>(null);
  const layEdit = useCallback((next: ComposerDraft | null) => {
    openEdit.current = next;
    setEdit(next);
  }, []);
  const change = useCallback(
    (apply: (content: ComposerDraft) => ComposerDraft) => {
      if (openEdit.current) layEdit(apply(openEdit.current));
      else updateDraft(key, apply);
    },
    [key, layEdit],
  );
  const setText = useCallback(
    (action: SetStateAction<string>) => change((content) => ({ ...content, text: resolve(action, content.text) })),
    [change],
  );
  const setImages = useCallback(
    (action: SetStateAction<SelectedImage[]>) =>
      change((content) => ({ ...content, images: resolve(action, content.images) })),
    [change],
  );
  return { content: (isEditing && edit) || draft, openEdit, layEdit, setText, setImages };
}

/**
 * The composer's text and images, kept per draft key so they outlive the screen. Editing a queued message
 * covers the draft and hides its quote; both come back however the edit ends. `keepEdit` makes the next end
 * add the edit's text to the draft instead of dropping it. Each start, switch and end opens a new session,
 * so a late save reply can tell whether the edit it belongs to is still open.
 */
export function useComposerDraft(key: string, options: Options) {
  const { isEditing, prefillText, onPrefillConsumed, copiedDraft, onCopiedDraftConsumed, focus } = options;
  const { content, openEdit, layEdit, setText, setImages } = useContent(key, isEditing);
  const quote = useRef<string | null>(null);
  const keep = useRef(false);
  const session = useRef(0);
  const wasEditing = useRef(isEditing);

  useEffect(() => {
    if (prefillText == null) return;
    const quotes = useComposerQuoteStore.getState();
    if (!openEdit.current) quote.current = quotes.quote;
    session.current += 1;
    layEdit({ text: prefillText, images: [] });
    quotes.clearQuote();
    onPrefillConsumed?.();
    setTimeout(focus, 100);
  }, [prefillText, onPrefillConsumed, openEdit, layEdit, focus]);

  // Declared before the copied-draft effect: a copy that ends an edit lands on the uncovered draft.
  useEffect(() => {
    const ended = wasEditing.current && !isEditing;
    wasEditing.current = isEditing;
    if (ended) session.current += 1;
    const edit = openEdit.current;
    if (!ended || !edit) return;
    const kept = keep.current ? edit.text : '';
    keep.current = false;
    layEdit(null);
    updateDraft(key, ({ text, images }) => ({ text: join(text, kept), images: [...images, ...edit.images] }));
    if (quote.current !== null) useComposerQuoteStore.getState().setQuote(quote.current);
  }, [isEditing, key, openEdit, layEdit]);

  useEffect(() => {
    if (!copiedDraft) return;
    setText((current) => join(current, copiedDraft.text));
    setImages((current) => [...current, ...copiedDraft.images]);
    onCopiedDraftConsumed?.();
    focus();
  }, [copiedDraft, onCopiedDraftConsumed, setText, setImages, focus]);

  const latest = () => openEdit.current ?? content;
  return {
    ...content,
    setText,
    setImages,
    keepEdit: () => {
      keep.current = true;
    },
    mark: (): EditMark => ({
      ...latest(),
      quote: useComposerQuoteStore.getState().quote,
      session: session.current,
    }),
    isOpen: (mark: EditMark) => mark.session === session.current,
    isUntouched: (mark: EditMark) => {
      const { text, images } = latest();
      const same = mark.text === text && mark.images === images;
      return same && mark.session === session.current && mark.quote === useComposerQuoteStore.getState().quote;
    },
  };
}
