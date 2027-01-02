import { useCallback, useEffect, useRef, type SetStateAction } from 'react';
import type { SelectedImage } from '../Composer';
import type { QueuedDraft } from './queued-draft';
import { useStoredDraft } from '../../../store/composer-drafts';
import { endEdit, openEdit, settleEdit, updateContent, useOpenEdit } from '../../../store/open-edits';

interface Options {
  copiedDraft?: QueuedDraft | null;
  onCopiedDraftConsumed?: () => void;
  focus: () => void;
}

const resolve = <T>(action: SetStateAction<T>, current: T) =>
  typeof action === 'function' ? (action as (value: T) => T)(current) : action;

function useSetters(key: string) {
  const setText = useCallback(
    (action: SetStateAction<string>) =>
      updateContent(key, (content) => {
        const text = resolve(action, content.text);
        return { ...content, text, refs: text ? content.refs : undefined };
      }),
    [key],
  );
  const setImages = useCallback(
    (action: SetStateAction<SelectedImage[]>) =>
      updateContent(key, (content) => ({ ...content, images: resolve(action, content.images) })),
    [key],
  );
  const setQuote = useCallback(
    (quote: string | undefined) => updateContent(key, (content) => ({ ...content, quote })),
    [key],
  );
  const addRef = useCallback(
    (label: string, path: string) =>
      updateContent(key, (content) => ({ ...content, refs: { ...content.refs, [label]: path } })),
    [key],
  );
  return { setText, setImages, setQuote, addRef };
}

/** What the message box holds: the chat's draft, or the edit of a waiting message that covers it. Both are stored. */
export function useComposerDraft(key: string, { copiedDraft, onCopiedDraftConsumed, focus }: Options) {
  const draft = useStoredDraft(key);
  const edit = useOpenEdit(key);
  const setters = useSetters(key);
  const { setText, setImages } = setters;

  const editId = edit?.id;
  const seen = useRef(editId);
  useEffect(() => {
    if (editId && editId !== seen.current) setTimeout(focus, 100);
    seen.current = editId;
  }, [editId, focus]);

  useEffect(() => {
    if (!copiedDraft) return;
    setText((current) => [current, copiedDraft.text].filter(Boolean).join('\n\n'));
    setImages((current) => [...current, ...copiedDraft.images]);
    onCopiedDraftConsumed?.();
    focus();
  }, [copiedDraft, onCopiedDraftConsumed, setText, setImages, focus]);

  return {
    ...(edit?.draft ?? draft),
    ...setters,
    isEditing: edit !== undefined,
    /** For a late answer to a save: what it was about, and whether that edit is still open. */
    mark: () => {
      const saved = openEdit(key);
      return {
        isOpen: () => saved !== undefined && openEdit(key)?.id === saved.id,
        settle: () => saved && settleEdit(key, saved),
      };
    },
    endEdit: (keep?: boolean) => endEdit(key, keep),
  };
}
