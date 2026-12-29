import { useEffect, type RefObject } from 'react';
import { useLayoutStore } from '@/store/layout';
import { onSurfaceIntent } from '@/store/surface-intents';
import { useRightColumn } from '@/store/right-column';

/** Portals (a dialog's backdrop too) and scrollbar thumbs render outside the column; a press in one is not outside it. */
const INSIDE =
  '[data-radix-popper-content-wrapper],[role="menu"],[role="dialog"],[data-slot="dialog-overlay"],.mf-scrollbar,[data-right-column-toggle]';
const OPEN_DIALOG = '[role="dialog"][data-state="open"],[role="alertdialog"][data-state="open"]';

const focusToggle = () => document.querySelector<HTMLElement>('[data-right-column-toggle]')?.focus();
const activeTabs = () =>
  useLayoutStore
    .getState()
    .run?.panes.map((pane) => pane.active)
    .join();

/** A floating column leaves on Escape, on a press outside it, and when a tab opens in the workspace. */
export function useColumnDismiss(rootRef: RefObject<HTMLElement | null>, floating: boolean) {
  useEffect(() => {
    if (!floating) return;
    const { dismiss } = useRightColumn.getState();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector(OPEN_DIALOG)) return;
      dismiss();
      focusToggle();
    };
    const onPointerDown = ({ target }: PointerEvent) => {
      if (!(target instanceof Element) || rootRef.current?.contains(target) || target.closest(INSIDE)) return;
      dismiss();
      // Where the press lands on something focusable, that keeps the focus.
      setTimeout(() => {
        if (!document.activeElement || document.activeElement === document.body) focusToggle();
      });
    };
    let tabs = activeTabs();
    const unsubscribe = useLayoutStore.subscribe(() => {
      if (tabs === (tabs = activeTabs())) return;
      dismiss();
    });
    // The file may be the one that is open already.
    const offIntent = onSurfaceIntent(({ type }) => type === 'open-file' && dismiss());
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      unsubscribe();
      offIntent();
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [rootRef, floating]);
}
