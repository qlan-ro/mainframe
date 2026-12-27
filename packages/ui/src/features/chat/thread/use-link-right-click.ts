import { useEffect } from 'react';

const LINK = '.mf-link, [data-file-path]';

/**
 * WebKit selects the words under a right-click before it asks for the menu. On a link, which has a menu of its own,
 * that would also open the bar over a selection. A selection made before the press stays.
 */
export function useLinkRightClick(): void {
  useEffect(() => {
    let before: (Node | number | null)[] | undefined;
    const ends = () => {
      const selection = window.getSelection();
      if (!selection || selection.isCollapsed) return [];
      return [selection.anchorNode, selection.anchorOffset, selection.focusNode, selection.focusOffset];
    };
    const onMouseDown = (event: MouseEvent) => {
      before = event.button === 2 || event.ctrlKey ? ends() : undefined;
    };
    const onContextMenu = ({ target }: MouseEvent) => {
      const known = before;
      before = undefined;
      if (!known || !(target instanceof Element) || !target.closest(LINK)) return;
      if (ends().some((end, index) => end !== known[index])) window.getSelection()?.removeAllRanges();
    };
    document.addEventListener('mousedown', onMouseDown, true);
    document.addEventListener('contextmenu', onContextMenu, true);
    return () => {
      document.removeEventListener('mousedown', onMouseDown, true);
      document.removeEventListener('contextmenu', onContextMenu, true);
    };
  }, []);
}
