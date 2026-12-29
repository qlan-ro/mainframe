import { useEffect, type RefObject } from 'react';
import { useFloatingDismiss } from '@/lib/use-floating-dismiss';
import { useLayoutStore } from '@/store/layout';
import { onSurfaceIntent } from '@/store/surface-intents';
import { useRightColumn } from '@/store/right-column';

const activeTabs = () =>
  useLayoutStore
    .getState()
    .run?.panes.map((pane) => pane.active)
    .join();

/** A floating column also leaves when a tab opens in the workspace. */
export function useColumnDismiss(ref: RefObject<HTMLElement | null>, floating: boolean) {
  const dismiss = useRightColumn((s) => s.dismiss);
  useFloatingDismiss({ ref, floating, toggle: '[data-right-column-toggle]', dismiss });
  useEffect(() => {
    if (!floating) return;
    let tabs = activeTabs();
    const unsubscribe = useLayoutStore.subscribe(() => {
      if (tabs === (tabs = activeTabs())) return;
      dismiss();
    });
    // The file may be the one that is open already.
    const offIntent = onSurfaceIntent(({ type }) => type === 'open-file' && dismiss());
    return () => {
      unsubscribe();
      offIntent();
    };
  }, [floating, dismiss]);
}
