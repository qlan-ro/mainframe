/** Git can answer after the branch menu was closed, or made way for another chat's: then only a toast can say so. */
import { useCallback, useLayoutEffect, useRef } from 'react';
import { mfToast } from '@/lib/toast';

type View = 'open' | 'closed' | 'gone';
export type MenuView = () => View;

export function useMenuView(open: boolean): MenuView {
  const view = useRef<View>('closed');
  useLayoutEffect(() => {
    view.current = open ? 'open' : 'closed';
    return () => {
      view.current = 'gone';
    };
  }, [open]);
  return useCallback(() => view.current, []);
}

/** In place of the conflicts dialog, which goes with the menu. */
export function toastConflicts(operation: 'Merge' | 'Rebase', branch: string): void {
  mfToast.error(`${operation} stopped at conflicts`, {
    description: `The same lines changed here and on ${branch}. Open that session’s branch menu to resolve them.`,
  });
}
