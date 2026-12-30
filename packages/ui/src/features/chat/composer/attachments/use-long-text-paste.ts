import { watchPlace } from '@/features/sessions/new-thread/draft-place';
import { useEffect, useRef, type ClipboardEvent, type KeyboardEvent } from 'react';
import { useAui, useAuiEvent } from '@assistant-ui/react';
import { holdKey } from '@/features/credentials/pasted-key/held-keys';
import { looksLikeKey } from '@/features/credentials/pasted-key/looks-like-key';
import { mfToast } from '@/lib/toast';
import { LONG_TEXT_THRESHOLD, PASTED_TEXT_MEDIA_TYPE } from '../../pasted-text';
import { FILE_SIZE_LIMIT_MB, MAX_ATTACHMENT_SIZE, withId } from '../attachment-adapter';
import { draftItemsOf, useDraftContent, type DraftQuote } from '../draft-content/draft-content-store';
import { useSideAwareChatId, useSideChatScope } from '@/features/side-chat/side-chat-scope';
import { pastedAnswer } from '../../copied-answer';
import { readLiveComposerState } from '../read-live-composer-state';

type Composer = ReturnType<typeof useAui>['composer'];

const FIELD = '[data-mf-composer-input]';
let lastPaste = 0;

function longClipboardText(clipboard: DataTransfer): string | undefined {
  if (clipboard.files.length || clipboard.types.includes('Files')) return;
  const text = clipboard.getData('text/plain');
  if (text.length <= LONG_TEXT_THRESHOLD) return;
  return text;
}

function makePasteFile(text: string): File | undefined {
  if (
    text.length > MAX_ATTACHMENT_SIZE ||
    (text.length * 3 > MAX_ATTACHMENT_SIZE && new TextEncoder().encode(text).length > MAX_ATTACHMENT_SIZE)
  ) {
    mfToast.error(`Pasted text is too large. Max file size is ${FILE_SIZE_LIMIT_MB}MB.`);
    return;
  }
  lastPaste = Math.max(lastPaste + 1, Date.now());
  return new File([text], `pasted-text-${lastPaste}.txt`, { type: PASTED_TEXT_MEDIA_TYPE });
}

function usePasteUndo(composer: Composer, threadId?: string) {
  const history = useRef<{ after: string; run: () => void; active: () => boolean }[]>([]);
  useEffect(() => {
    history.current = [];
  }, [threadId]);
  useAuiEvent('composer.send', () => {
    history.current = [];
  });
  useAuiEvent('composer.textChange', ({ origin }) => {
    if (origin === 'reset' || origin === 'send') history.current = [];
  });
  function remember(before: string, after: string, run: () => void, active = () => true) {
    if (history.current[history.current.length - 1]?.after !== before) history.current = [];
    const current = watchPlace(threadId ?? '');
    history.current.push({ after, run, active: () => current() && active() });
  }
  function undo(event: KeyboardEvent) {
    let edit = history.current[history.current.length - 1];
    while (edit && !edit.active()) {
      history.current.pop();
      edit = history.current[history.current.length - 1];
    }
    if (!edit || readLiveComposerState(composer).text !== edit.after) {
      history.current = [];
      return false;
    }
    history.current.pop();
    event.preventDefault();
    event.stopPropagation();
    edit.run();
    return true;
  }
  return {
    remember,
    undo,
    clear: () => {
      history.current = [];
    },
  };
}

function asText(
  composer: Composer,
  threadId: string | undefined,
  remember: ReturnType<typeof usePasteUndo>['remember'],
): InsertPasteAsText {
  return ({ file, id, note }, pasted, remove) => {
    const text = note.trim() ? `${pasted}\n\n${note}` : pasted;
    const target = threadId && composer.__internal_getRuntime?.();
    const current = watchPlace(threadId ?? '');
    void remove()
      .then(() => {
        if (!current()) return;
        const field = target || composer;
        const before = readLiveComposerState(field).text;
        const after = before ? `${before}\n${text}` : text;
        field.setText(after);
        remember(before, after, () => {
          field.setText(before);
          void field.addAttachment(withId(file, id)).catch(() => {});
          if (threadId) useDraftContent.getState().noteOn(threadId, { on: 'file', id, name: file.name }, note);
        });
      })
      .catch(() => {});
  };
}

function usePasteKeys(undo: ReturnType<typeof usePasteUndo>['undo']) {
  const insertPlain = useRef(false);
  const reset = () => {
    insertPlain.current = false;
  };
  function onKeyDownCapture(event: KeyboardEvent) {
    if (!(event.target instanceof Element) || !event.target.closest(FIELD)) return;
    const undoKey =
      (event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'z';
    if (undoKey && undo(event)) return;
    insertPlain.current = (event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === 'v';
  }
  return { insertPlain, reset, onKeyDownCapture };
}

function attachPaste(
  composer: Composer,
  threadId: string | undefined,
  remember: ReturnType<typeof usePasteUndo>['remember'],
  file: File,
) {
  const before = readLiveComposerState(composer).text;
  const current = watchPlace(threadId ?? '');
  const added = composer.addAttachment(file);
  remember(
    before,
    before,
    () => {
      void added
        .then(() => {
          if (!current()) return;
          const attachment = readLiveComposerState(composer).attachments.find((entry) => entry.file === file);
          if (attachment) return composer.attachment({ id: attachment.id }).remove();
        })
        .catch(() => {});
    },
    () => readLiveComposerState(composer).attachments.some((entry) => entry.file === file),
  );
  void added.catch(() => {});
}

/** Adds the quote to the message. Answers with how to take it back, and whether it is still there. */
function placeQuote(threadId: string, quote: Omit<DraftQuote, 'id'>): [() => void, () => boolean] {
  const id = crypto.randomUUID();
  const { restore, remove } = useDraftContent.getState();
  restore(threadId, [{ ...quote, id }], 'below');
  return [() => remove(threadId, id), () => draftItemsOf(threadId).some((item) => item.id === id)];
}

/** A pasted key stays out of the message, also as a file or as plain text. */
function holdBack(event: ClipboardEvent, threadId: string): boolean {
  const text = event.clipboardData.getData('text/plain');
  if (!looksLikeKey(text)) return false;
  event.preventDefault();
  event.stopPropagation();
  holdKey(threadId, { text });
  return true;
}

export function useLongTextPaste(threadId?: string) {
  const { composer, thread } = useAui();
  const { remember, undo, clear } = usePasteUndo(composer, threadId);
  const { insertPlain, reset, onKeyDownCapture } = usePasteKeys(undo);
  const own = useSideAwareChatId();
  const chatId = useSideChatScope()?.parentChatId ?? own ?? undefined;
  const handlers = {
    onKeyDownCapture,
    onInputCapture: clear,
    onKeyUpCapture: reset,
    onBlurCapture: reset,
    onPasteCapture(event: ClipboardEvent) {
      if (event.defaultPrevented) return;
      if (!(event.target instanceof Element) || !event.target.closest(FIELD)) return;
      if (threadId && holdBack(event, threadId)) return;
      if (insertPlain.current) return;
      const plain = event.clipboardData.files.length ? '' : event.clipboardData.getData('text/plain');
      const answer = threadId && pastedAnswer(plain, chatId);
      if (answer) {
        event.preventDefault();
        event.stopPropagation();
        const { text } = readLiveComposerState(composer);
        remember(text, text, ...placeQuote(threadId, answer));
        return;
      }
      if (!thread.getState().capabilities.attachments) return;
      const text = longClipboardText(event.clipboardData);
      if (!text) return;
      event.preventDefault();
      event.stopPropagation();
      const file = makePasteFile(text);
      if (!file) return;
      attachPaste(composer, threadId, remember, file);
    },
  };
  return {
    handlers,
    /** Attaches a text too long for the field. False for one that fits. */
    attachLong: (text: string) => {
      if (text.length <= LONG_TEXT_THRESHOLD || !thread.getState().capabilities.attachments) return false;
      const file = makePasteFile(text);
      if (file) attachPaste(composer, threadId, remember, file);
      return true;
    },
    insertAsText: asText(composer, threadId, remember),
  };
}

/** The note on its card goes into the text too. */
export type InsertPasteAsText = (
  paste: { file: File; id: string; note: string },
  text: string,
  remove: () => Promise<void>,
) => void;
