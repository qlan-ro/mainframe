import { useEffect, useRef, type ClipboardEvent, type KeyboardEvent } from 'react';
import { useAui, useAuiEvent } from '@assistant-ui/react';
import { mfToast } from '@/lib/toast';
import { LONG_TEXT_THRESHOLD, PASTED_TEXT_MEDIA_TYPE } from '../../pasted-text';
import { FILE_SIZE_LIMIT_MB, MAX_ATTACHMENT_SIZE } from '../attachment-adapter';
import { readLiveComposerState } from '../read-live-composer-state';

const FIELD = '[data-mf-composer-input], [data-testid="composer-segment-input"]';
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

function usePasteUndo(composer: ReturnType<typeof useAui>['composer'], threadId?: string) {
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
    history.current.push({ after, run, active });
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

export function useLongTextPaste(threadId?: string) {
  const { composer, thread } = useAui();
  const { remember, undo, clear } = usePasteUndo(composer, threadId);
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
  function insertAsText(file: File, text: string, remove: () => Promise<void>) {
    void remove()
      .then(() => {
        const before = readLiveComposerState(composer).text;
        const after = before ? `${before}\n${text}` : text;
        composer.setText(after);
        remember(before, after, () => {
          composer.setText(before);
          void composer.addAttachment(file).catch(() => {});
        });
      })
      .catch(() => {});
  }

  const handlers = {
    onKeyDownCapture,
    onInputCapture: clear,
    onKeyUpCapture: reset,
    onBlurCapture: reset,
    onPasteCapture(event: ClipboardEvent) {
      if (insertPlain.current || event.defaultPrevented) return;
      if (!(event.target instanceof Element) || !event.target.closest(FIELD)) return;
      if (!thread.getState().capabilities.attachments) return;
      const text = longClipboardText(event.clipboardData);
      if (!text) return;
      event.preventDefault();
      event.stopPropagation();
      const file = makePasteFile(text);
      if (!file) return;
      const before = readLiveComposerState(composer).text;
      const added = composer.addAttachment(file);
      remember(
        before,
        before,
        () => {
          void added
            .then(() => {
              const attachment = readLiveComposerState(composer).attachments.find((entry) => entry.file === file);
              if (attachment) return composer.attachment({ id: attachment.id }).remove();
            })
            .catch(() => {});
        },
        () => readLiveComposerState(composer).attachments.some((entry) => entry.file === file),
      );
      void added.catch(() => {});
    },
  };
  return {
    handlers,
    insertAsText,
  };
}

export type InsertPasteAsText = ReturnType<typeof useLongTextPaste>['insertAsText'];
