import { useRef, type ClipboardEvent, type KeyboardEvent } from 'react';
import { useAui } from '@assistant-ui/react';
import { LONG_TEXT_THRESHOLD } from '../../pasted-text';

const FIELD = '[data-mf-composer-input], [data-testid="composer-segment-input"]';
let lastPaste = 0;

export function longTextPasteFile(clipboard: DataTransfer): File | undefined {
  if (clipboard.files.length || clipboard.types.includes('Files')) return;
  const text = clipboard.getData('text/plain');
  if (text.length <= LONG_TEXT_THRESHOLD) return;
  lastPaste = Math.max(lastPaste + 1, Date.now());
  return new File([text], `pasted-text-${lastPaste}.txt`, { type: 'text/plain' });
}

export function useLongTextPaste() {
  const { composer, thread } = useAui();
  const insertPlain = useRef(false);
  const reset = () => {
    insertPlain.current = false;
  };

  return {
    onKeyDownCapture(event: KeyboardEvent) {
      insertPlain.current = (event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === 'v';
    },
    onKeyUpCapture: reset,
    onBlurCapture: reset,
    onPasteCapture(event: ClipboardEvent) {
      if (insertPlain.current || event.defaultPrevented) return;
      if (!(event.target instanceof Element) || !event.target.closest(FIELD)) return;
      if (!thread.getState().capabilities.attachments) return;
      const file = longTextPasteFile(event.clipboardData);
      if (!file) return;
      event.preventDefault();
      event.stopPropagation();
      // The attachment adapter shows the existing size-limit toast.
      void composer.addAttachment(file).catch(() => {});
    },
  };
}
