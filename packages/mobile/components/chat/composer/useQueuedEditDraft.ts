import { useEffect, useRef, type Dispatch, type SetStateAction } from 'react';
import type { SelectedImage } from '../Composer';
import type { QueuedDraft } from './queued-draft';
import { useComposerQuoteStore } from '../../../store/composer-quote';

type Draft = { text: string; images: SelectedImage[]; quote: string | null };
export type EditMark = Draft & { session: number };

interface Options {
  isEditing: boolean;
  prefillText?: string | null;
  onPrefillConsumed?: () => void;
  copiedDraft?: QueuedDraft | null;
  onCopiedDraftConsumed?: () => void;
  text: string;
  images: SelectedImage[];
  setText: Dispatch<SetStateAction<string>>;
  setImages: Dispatch<SetStateAction<SelectedImage[]>>;
  focus: () => void;
}

const join = (...parts: string[]) => parts.filter(Boolean).join('\n\n');

/**
 * Editing a queued message borrows the composer: the unsent draft, its images and its quote are
 * set aside when the edit starts and come back however it ends. `keepEdit` makes the next end
 * add the edit's text to the restored draft instead of dropping it. Each start, switch and end
 * opens a new session, so a late save reply can tell whether the edit it belongs to is still open.
 */
export function useQueuedEditDraft(options: Options) {
  const { isEditing, prefillText, onPrefillConsumed, copiedDraft, onCopiedDraftConsumed } = options;
  const { text, images, setText, setImages, focus } = options;
  const saved = useRef<Draft | null>(null);
  const keep = useRef(false);
  const session = useRef(0);
  const wasEditing = useRef(isEditing);
  const latest = useRef({ text, images });
  useEffect(() => {
    latest.current = { text, images };
  }, [text, images]);

  useEffect(() => {
    if (prefillText == null) return;
    const quotes = useComposerQuoteStore.getState();
    saved.current ??= { ...latest.current, quote: quotes.quote };
    session.current += 1;
    setText(prefillText);
    setImages([]);
    quotes.clearQuote();
    onPrefillConsumed?.();
    setTimeout(focus, 100);
  }, [prefillText, onPrefillConsumed, setText, setImages, focus]);

  // Declared before the copied-draft effect: a copy that ends an edit lands on the restored draft.
  useEffect(() => {
    const ended = wasEditing.current && !isEditing;
    wasEditing.current = isEditing;
    if (ended) session.current += 1;
    const draft = saved.current;
    if (!ended || !draft) return;
    saved.current = null;
    const edit = keep.current;
    keep.current = false;
    setText((current) => (edit ? join(draft.text, current) : draft.text));
    setImages((current) => [...draft.images, ...current]);
    if (draft.quote !== null) useComposerQuoteStore.getState().setQuote(draft.quote);
  }, [isEditing, setText, setImages]);

  useEffect(() => {
    if (!copiedDraft) return;
    setText((current) => join(current, copiedDraft.text));
    setImages((current) => [...current, ...copiedDraft.images]);
    onCopiedDraftConsumed?.();
    focus();
  }, [copiedDraft, onCopiedDraftConsumed, setText, setImages, focus]);

  return {
    keepEdit: () => {
      keep.current = true;
    },
    mark: (): EditMark => ({
      ...latest.current,
      quote: useComposerQuoteStore.getState().quote,
      session: session.current,
    }),
    isOpen: (mark: EditMark) => mark.session === session.current,
    isUntouched: (mark: EditMark) =>
      mark.session === session.current &&
      mark.text === latest.current.text &&
      mark.images === latest.current.images &&
      mark.quote === useComposerQuoteStore.getState().quote,
  };
}
