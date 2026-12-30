import { useLayoutEffect } from 'react';
import { useKeptForm } from './kept-forms';
import { showUnsaved } from './unsaved-notice';

interface Options {
  /** Whether the form holds something a close would lose. */
  changed: boolean;
  /** While a save is on its way, nothing closes the form. */
  saving: boolean;
  /** Such as “New bot wasn’t saved”. */
  notice: string;
  onClose: () => void;
  /** For a form whose text is stored apart from it: takes the text out and returns the way back. */
  putAway?: () => () => void;
}

/** Closes a form at once. A changed one leaves a notice that reopens it with everything typed. */
export function useUnsavedForm({ changed, saving, notice, onClose, putAway }: Options) {
  const { shown, keep, tell } = useKeptForm();
  useLayoutEffect(() => tell(changed && !saving && !putAway ? notice : undefined));
  function leave(next: () => void = onClose): void {
    if (saving) return;
    if (changed && putAway) showUnsaved(notice, putAway());
    else if (changed) keep(notice);
    next();
  }

  /** For the dialog's `onInteractOutside`: a stray click never closes a changed form. */
  function keepOpen(event: Event): void {
    if (changed || saving) event.preventDefault();
  }

  return { leave, keepOpen, shown };
}
