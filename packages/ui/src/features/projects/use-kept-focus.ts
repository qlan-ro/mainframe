import { useEffect } from 'react';

const nameOf = (control: HTMLElement) => control.dataset.testid;

/** `list` draws a project's name anew when it goes to or from the top. This gives the keyboard back to the control that had it. */
export function useKeptFocus(list: HTMLElement | null): void {
  useEffect(() => {
    if (!list) return;
    let last: HTMLElement | null = null;
    const came = ({ target }: FocusEvent) => {
      last = target as HTMLElement;
    };
    // Some browsers report a removed control as left by the person. The observer runs before this timer.
    const left = () =>
      setTimeout(() => {
        if (!list.contains(document.activeElement)) last = null;
      });
    const observer = new MutationObserver(() => {
      if (!last || last.isConnected || document.activeElement !== document.body) return;
      const name = nameOf(last);
      const controls = [...list.querySelectorAll<HTMLElement>('[data-project-head] [data-testid]')];
      controls.find((control) => nameOf(control) === name)?.focus({ preventScroll: true });
    });
    list.addEventListener('focusin', came);
    list.addEventListener('focusout', left);
    observer.observe(list, { childList: true, subtree: true });
    return () => {
      list.removeEventListener('focusin', came);
      list.removeEventListener('focusout', left);
      observer.disconnect();
    };
  }, [list]);
}
