/** Which pane's web page has the keyboard. The page is a native view above the DOM, so the document only sees the window blur. */
import { isAppWindowFocused } from '@/lib/tauri/bridge';
import { useActiveBasesStore } from './active-bases-store';
import { useLayoutStore } from './layout';
import { filterRunByScope } from './run-scope-filter';

const PAGES = new Set(['preview', 'url', 'html']);
let focused: string | null = null;

export const paneWithPageFocus = (): string | null => focused;

function paneWithPage(pointed: string | undefined): string | null {
  const run = filterRunByScope(useLayoutStore.getState().run, useActiveBasesStore.getState().scopeKey);
  const panes = run?.panes.filter(({ active, tabs }) => PAGES.has(tabs.find(({ id }) => id === active)?.kind ?? ''));
  return (panes?.find(({ id }) => id === pointed) ?? panes?.[0])?.id ?? null;
}

export function watchPageFocus(): () => void {
  let pointed: string | undefined;
  const onPointer = ({ target }: Event) => {
    if (target instanceof Element)
      pointed = target.closest<HTMLElement>('[data-workspace-pane]')?.dataset.workspacePane;
  };
  const onFocus = () => (focused = null);
  const onBlur = async () => {
    const page = (await isAppWindowFocused()) && !document.hasFocus();
    focused = page ? paneWithPage(pointed) : null;
  };
  window.addEventListener('pointerover', onPointer, true);
  window.addEventListener('focus', onFocus);
  window.addEventListener('blur', onBlur);
  return () => {
    onFocus();
    window.removeEventListener('pointerover', onPointer, true);
    window.removeEventListener('focus', onFocus);
    window.removeEventListener('blur', onBlur);
  };
}
