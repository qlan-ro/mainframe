import { requestDiscard } from '@/lib/confirm-discard';

interface Options {
  /** Whether the form holds something a close would lose. */
  changed: boolean;
  /** While a save is on its way, nothing closes the form. */
  saving: boolean;
  /** What is lost, in one sentence. */
  body: string;
  onClose: () => void;
  onDiscard?: () => void;
}

/** Closes an unchanged form at once and asks before a changed one is lost. */
export function useDiscardGuard({ changed, saving, body, onClose, onDiscard }: Options) {
  function leave(next: () => void = onClose): void {
    if (saving) return;
    if (!changed) {
      next();
      return;
    }
    void requestDiscard({ body, testid: 'discard-confirm' }).then((discard) => {
      if (!discard) return;
      onDiscard?.();
      next();
    });
  }

  /** For the dialog's `onInteractOutside`: a stray click never closes a changed form. */
  function keepOpen(event: Event): void {
    if (changed || saving) event.preventDefault();
  }

  return { leave, keepOpen };
}
